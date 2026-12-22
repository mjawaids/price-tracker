-- SpendLess Pro: who has it, the Free limits and Paddle's subscription events.
--
-- - billing_settings: one row the owner fills in to open sales (docs/deployment.md,
--   "SpendLess Pro"). Until `sales_opened_at` is set nothing is limited and nothing is
--   for sale, so this migration changes nothing for anyone by itself.
-- - subscriptions: one row per Paddle subscription, written only by paddle_event().
-- - my_plan(): the signed-in person's plan, their receipts this month and, when sales
--   are open, what the checkout needs (public values only).
-- - Free saves 3 receipts a calendar month (UTC). A trigger enforces it on
--   price_reports, so it holds for save_receipt() and for direct inserts alike.
-- - paddle_event(): called by netlify/edge-functions/paddle.ts with the raw webhook
--   body. It checks Paddle's signature itself, against a secret kept in Supabase Vault
--   ('spendless_paddle_webhook_secret'), so the site never holds a service-role key.
--
-- Beta: accounts made before sales opened keep Pro, free, for 12 months from that day.
--
-- SECURITY DEFINER here (all with a pinned search_path): plan_of (internal), my_plan
-- (answers only for auth.uid()), the receipt limit's trigger function and paddle_event
-- (does nothing without a valid signature).

-- ── Settings (the owner's; clients can't read them) ──────────────────────────
CREATE TABLE IF NOT EXISTS spendless.billing_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id), -- one row
  sales_opened_at timestamptz,
  environment text NOT NULL DEFAULT 'production' CHECK (environment IN ('sandbox', 'production')),
  client_token text CHECK (client_token ~ '^(live|test)_[A-Za-z0-9]+$'),
  price_monthly text CHECK (price_monthly ~ '^pri_[a-z0-9]+$'),
  price_yearly text CHECK (price_yearly ~ '^pri_[a-z0-9]+$'),
  portal_url text CHECK (portal_url ~ '^https://([a-z-]+\.)*paddle\.com/'),
  -- Sales can't open half set up.
  CONSTRAINT billing_settings_ready CHECK (
    sales_opened_at IS NULL
    OR (client_token IS NOT NULL AND price_monthly IS NOT NULL AND price_yearly IS NOT NULL AND portal_url IS NOT NULL)
  )
);
INSERT INTO spendless.billing_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
ALTER TABLE spendless.billing_settings ENABLE ROW LEVEL SECURITY; -- no policies
REVOKE ALL ON spendless.billing_settings FROM anon, authenticated;
GRANT ALL ON spendless.billing_settings TO service_role;

-- ── Subscriptions ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS spendless.subscriptions (
  paddle_subscription_id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  paddle_customer_id text,
  status text NOT NULL CHECK (status IN ('active', 'trialing', 'past_due', 'paused', 'canceled')),
  billing_interval text NOT NULL CHECK (billing_interval IN ('monthly', 'yearly')),
  current_period_end timestamptz,
  -- Set while a cancellation waits for the end of the paid period.
  cancel_at timestamptz,
  -- Paddle's time for the event this row reflects: older events never overwrite it.
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subscriptions_user_idx ON spendless.subscriptions(user_id);
ALTER TABLE spendless.subscriptions ENABLE ROW LEVEL SECURITY; -- no policies: read through my_plan()
REVOKE ALL ON spendless.subscriptions FROM anon, authenticated;
GRANT ALL ON spendless.subscriptions TO service_role;

-- ── Whose plan is what ───────────────────────────────────────────────────────
-- source: 'open' (sales not open: everything is on), 'subscription', 'beta' or NULL (Free).
CREATE OR REPLACE FUNCTION spendless.plan_of(p_user uuid)
RETURNS TABLE (source text, until timestamptz, sub_status text, billing_interval text, cancel_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  opened timestamptz := (SELECT b.sales_opened_at FROM spendless.billing_settings b);
  joined timestamptz;
BEGIN
  -- A paid plan counts from its first event. past_due = Paddle is retrying the card.
  -- The 35 days cover late renewal events; a subscription Paddle stopped telling us
  -- about doesn't stay on for ever.
  RETURN QUERY
    SELECT 'subscription'::text, s.current_period_end, s.status, s.billing_interval, s.cancel_at
    FROM spendless.subscriptions s
    WHERE s.user_id = p_user AND s.status IN ('active', 'trialing', 'past_due')
      AND (s.current_period_end IS NULL OR s.current_period_end > now() - interval '35 days')
    ORDER BY s.current_period_end DESC NULLS LAST
    LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  IF opened IS NULL OR opened > now() THEN
    RETURN QUERY SELECT 'open'::text, NULL::timestamptz, NULL::text, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;

  SELECT u.created_at INTO joined FROM auth.users u WHERE u.id = p_user;
  IF joined < opened AND now() < opened + interval '12 months' THEN
    RETURN QUERY SELECT 'beta'::text, opened + interval '12 months', NULL::text, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;

  RETURN QUERY SELECT NULL::text, NULL::timestamptz, NULL::text, NULL::text, NULL::timestamptz;
END;
$$;
REVOKE ALL ON FUNCTION spendless.plan_of(uuid) FROM PUBLIC, anon, authenticated;

-- Receipts saved this calendar month (UTC). Every price of one receipt is inserted in
-- one transaction, so they share a created_at. Undoing a receipt gives it back. Copies the
-- nightly jobs make aren't new receipts: a merge's (copy_of) and those of a shop that
-- became shared (promote-suggestions.sql, known by their fixed ids; their created_at is
-- moved back, so they'd look like one more).
CREATE OR REPLACE FUNCTION spendless.receipts_this_month(p_user uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT count(DISTINCT r.created_at)::integer
  FROM spendless.price_reports r
  WHERE r.user_id = p_user AND r.source = 'receipt' AND r.copy_of IS NULL
    AND r.id <> md5('spendless-branch:' || r.store_id || ':' || r.user_id || ':' || r.product_id)::uuid
    AND r.created_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
$$;
REVOKE ALL ON FUNCTION spendless.receipts_this_month(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION spendless.my_plan()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  uid uuid := auth.uid();
  p record;
  b spendless.billing_settings;
  selling boolean;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO p FROM spendless.plan_of(uid);
  SELECT * INTO b FROM spendless.billing_settings;
  selling := b.sales_opened_at IS NOT NULL AND b.sales_opened_at <= now();
  RETURN jsonb_build_object(
    'pro', p.source IS NOT NULL,
    'source', p.source,
    'until', p.until,
    'status', p.sub_status,
    'interval', p.billing_interval,
    'cancel_at', p.cancel_at,
    'receipts_used', spendless.receipts_this_month(uid),
    'receipts_limit', 3,
    'resets_at', (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC',
    'checkout', CASE WHEN selling THEN jsonb_build_object(
      'environment', b.environment, 'token', b.client_token,
      'monthly', b.price_monthly, 'yearly', b.price_yearly, 'portal', b.portal_url
    ) END
  );
END;
$$;
REVOKE ALL ON FUNCTION spendless.my_plan() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION spendless.my_plan() TO authenticated, service_role;

-- ── Free: 3 receipts a month ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION spendless.price_reports_receipt_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  -- Scripts and the service role (no signed-in user) are trusted, as in the row trigger.
  IF uid IS NULL OR NOT EXISTS (SELECT 1 FROM added a WHERE a.source = 'receipt') THEN
    RETURN NULL;
  END IF;
  -- One at a time per person, so two saves at once can't both be the third.
  PERFORM pg_advisory_xact_lock(hashtextextended('spendless.receipt_limit:' || uid::text, 0));
  -- AFTER the insert: the new receipt is in the count.
  IF spendless.receipts_this_month(uid) > 3
     AND (SELECT p.source FROM spendless.plan_of(uid) p) IS NULL THEN
    RAISE EXCEPTION 'Free saves 3 receipts a month' USING ERRCODE = 'PT402';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION spendless.price_reports_receipt_limit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS price_reports_receipt_limit ON spendless.price_reports;
CREATE TRIGGER price_reports_receipt_limit
  AFTER INSERT ON spendless.price_reports
  REFERENCING NEW TABLE AS added
  FOR EACH STATEMENT EXECUTE FUNCTION spendless.price_reports_receipt_limit();

-- ── Paddle's events ──────────────────────────────────────────────────────────
-- `Paddle-Signature: ts=…;h1=…` where h1 = HMAC-SHA256(secret, ts || ':' || raw body)
-- (more than one h1 while the secret is being rotated). No age check: retries can come
-- days later, and a replayed event is never newer than what the row already holds.
CREATE OR REPLACE FUNCTION spendless.paddle_event(p_body text, p_signature text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  secret text;
  ts text;
  expected text;
  ev jsonb;
  sub jsonb;
  uid uuid;
BEGIN
  SELECT v.decrypted_secret INTO secret FROM vault.decrypted_secrets v
  WHERE v.name = 'spendless_paddle_webhook_secret';
  IF coalesce(secret, '') = '' THEN
    RAISE EXCEPTION 'The webhook secret is not set' USING ERRCODE = 'PT503';
  END IF;

  ts := substring(p_signature FROM '(?:^|;)\s*ts=([0-9]+)');
  expected := encode(extensions.hmac(convert_to(coalesce(ts, '') || ':' || coalesce(p_body, ''), 'UTF8'), convert_to(secret, 'UTF8'), 'sha256'), 'hex');
  -- Compared as digests, so timing says nothing about how much of h1 was right.
  IF ts IS NULL OR NOT EXISTS (
    SELECT 1 FROM regexp_matches(p_signature, '(?:^|;)\s*h1=([0-9a-f]{64})', 'g') m
    WHERE sha256(convert_to(m[1], 'UTF8')) = sha256(convert_to(expected, 'UTF8'))
  ) THEN
    RAISE EXCEPTION 'Bad signature' USING ERRCODE = 'PT401';
  END IF;

  ev := p_body::jsonb;
  IF ev ->> 'event_type' NOT LIKE 'subscription.%' THEN
    RETURN 'ignored';
  END IF;
  sub := ev -> 'data';

  -- Whose it is: set once, when the subscription first appears. The Paddle account sells
  -- other Ibexoft products too, and every webhook gets every event, so a new one counts
  -- only at SpendLess's own prices (never on what custom_data claims). One we know stays
  -- ours if the prices change later.
  SELECT s.user_id INTO uid FROM spendless.subscriptions s WHERE s.paddle_subscription_id = sub ->> 'id';
  IF uid IS NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(sub -> 'items') i, spendless.billing_settings b
      WHERE i -> 'price' ->> 'id' IN (b.price_monthly, b.price_yearly)
    ) THEN
      RETURN 'ignored';
    END IF;
    IF sub -> 'custom_data' ->> 'user_id' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
      SELECT u.id INTO uid FROM auth.users u WHERE u.id = (sub -> 'custom_data' ->> 'user_id')::uuid;
    END IF;
    IF uid IS NULL THEN
      RETURN 'no_user';
    END IF;
  END IF;

  INSERT INTO spendless.subscriptions AS s
    (paddle_subscription_id, user_id, paddle_customer_id, status, billing_interval, current_period_end, cancel_at, occurred_at)
  VALUES (
    sub ->> 'id', uid, sub ->> 'customer_id', sub ->> 'status',
    CASE WHEN sub -> 'items' -> 0 -> 'price' -> 'billing_cycle' ->> 'interval' = 'year' THEN 'yearly' ELSE 'monthly' END,
    (sub -> 'current_billing_period' ->> 'ends_at')::timestamptz,
    CASE WHEN sub -> 'scheduled_change' ->> 'action' = 'cancel'
      THEN (sub -> 'scheduled_change' ->> 'effective_at')::timestamptz END,
    (ev ->> 'occurred_at')::timestamptz
  )
  ON CONFLICT (paddle_subscription_id) DO UPDATE SET
    paddle_customer_id = EXCLUDED.paddle_customer_id,
    status = EXCLUDED.status,
    billing_interval = EXCLUDED.billing_interval,
    current_period_end = EXCLUDED.current_period_end,
    cancel_at = EXCLUDED.cancel_at,
    occurred_at = EXCLUDED.occurred_at,
    updated_at = now()
  WHERE s.occurred_at <= EXCLUDED.occurred_at;
  RETURN 'ok';
END;
$$;
-- Signed out: Paddle has no account here. The signature is the check.
REVOKE ALL ON FUNCTION spendless.paddle_event(text, text) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION spendless.paddle_event(text, text) TO anon, service_role;
