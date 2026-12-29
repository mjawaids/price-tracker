-- New accounts for the SpendLess list in Brevo.
--
-- - app_users: who has opened SpendLess signed in. The sign-in accounts are shared with
--   the other apps in this project, so an account alone doesn't say it's SpendLess's. The
--   app adds the person's own row (src/lib/appUser.ts).
-- - brevo_sync: one row, the owner's. ibexoft.com makes the key and never shows it; this is
--   its SHA-256, which can't be turned back into the key, so it may be public.
-- - brevo_signups: one row per account that is done.
-- - brevo_signups(): ibexoft.com calls it every 15 minutes (Brevo accepts calls only from
--   known server addresses, and that site's is one). It returns the accounts still waiting;
--   the next call reports what became of them, so an outage on either side loses nobody.
--
-- Only accounts made from an hour after this migration are ever handed out: by then the
-- sign-in screen that tells people about the emails is live.

-- ── Who uses SpendLess ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS spendless.app_users (
  user_id uuid PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  first_seen_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE spendless.app_users ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own row: read" ON spendless.app_users FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Own row: add" ON spendless.app_users FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
REVOKE ALL ON spendless.app_users FROM anon, authenticated;
GRANT SELECT, INSERT (user_id) ON spendless.app_users TO authenticated;
GRANT ALL ON spendless.app_users TO service_role;

-- ── The sync's own tables (clients can't read them) ──────────────────────────
CREATE TABLE IF NOT EXISTS spendless.brevo_sync (
  id boolean PRIMARY KEY DEFAULT true CHECK (id), -- one row
  key_sha256 text NOT NULL CHECK (key_sha256 ~ '^[0-9a-f]{64}$'),
  since timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS spendless.brevo_signups (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  result text NOT NULL CHECK (result IN ('added', 'unsubscribed', 'refused')),
  done_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE spendless.brevo_sync ENABLE ROW LEVEL SECURITY; -- no policies
ALTER TABLE spendless.brevo_signups ENABLE ROW LEVEL SECURITY; -- no policies
REVOKE ALL ON spendless.brevo_sync, spendless.brevo_signups FROM anon, authenticated;
GRANT ALL ON spendless.brevo_sync, spendless.brevo_signups TO service_role;

INSERT INTO spendless.brevo_sync (key_sha256, since)
VALUES ('7e68c3a2dfca6e390aca850e700d1cebb7992c06b3b9ac290d4a24671b1699e7', now() + interval '1 hour')
ON CONFLICT (id) DO NOTHING;

-- ── What ibexoft.com calls ───────────────────────────────────────────────────
-- p_done: [{"id": <user id>, "result": "added" | "unsubscribed" | "refused"}].
-- Returns [{"id", "email", "name"}], oldest first, 50 at most.
-- SECURITY DEFINER because clients can't read auth.users; it answers nobody without the key.
CREATE OR REPLACE FUNCTION spendless.brevo_signups(p_key text, p_done jsonb DEFAULT '[]')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  start timestamptz;
BEGIN
  SELECT s.since INTO start FROM spendless.brevo_sync s
  WHERE s.key_sha256 = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex');
  IF start IS NULL THEN
    RAISE EXCEPTION 'Wrong key' USING ERRCODE = '42501';
  END IF;

  -- The join skips an account deleted in the meantime.
  INSERT INTO spendless.brevo_signups (user_id, result)
  SELECT u.id, d.result
  FROM jsonb_to_recordset(p_done) AS d(id uuid, result text)
  JOIN auth.users u ON u.id = d.id
  ON CONFLICT (user_id) DO NOTHING;

  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', w.id, 'email', w.email, 'name', w.name) ORDER BY w.created_at)
    FROM (
      SELECT u.id, u.email, u.created_at,
             left(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', ''), 100) AS name
      FROM spendless.app_users a
      JOIN auth.users u ON u.id = a.user_id
      WHERE u.created_at >= start
        AND u.email_confirmed_at IS NOT NULL
        AND u.email <> ''
        AND NOT EXISTS (SELECT 1 FROM spendless.brevo_signups b WHERE b.user_id = u.id)
      ORDER BY u.created_at
      LIMIT 50
    ) w
  ), '[]'::jsonb);
END;
$$;
-- ibexoft.com has no account here. The key is the check.
REVOKE ALL ON FUNCTION spendless.brevo_signups(text, jsonb) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION spendless.brevo_signups(text, jsonb) TO anon, service_role;
