// SpendLess Pro (lazy): what it adds, the monthly/yearly choice and Paddle's checkout, or
// the plan the person already has. Opened from Profile, from what Free leaves out, and from
// the landing page's link (src/lib/upgrade.ts; topic `yearly:go` starts the checkout by
// itself). Inside the Google Play app it only describes the plans: no price, button or
// link (src/lib/playBuild.ts).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useCompare } from '../../contexts/CompareContext';
import { useSettings } from '../../contexts/SettingsContext';
import { openCheckout } from '../../lib/paddle';
import { FREE_RECEIPTS, markPaid, paymentPending, planDate, PlanInfo, portalUrl, PRO_PRICE, refreshPlan, usePlan } from '../../lib/plan';
import { isPlayBuild } from '../../lib/playBuild';
import type { BillingInterval } from '../../lib/upgrade';
import { trackUserAction } from '../../utils/analytics';
import { Btn, Icon, IconName, Sheet } from '../ui';

const track = (action: string, details?: Record<string, unknown>) => {
  if (typeof window.gtag !== 'undefined') trackUserAction(action, details);
};

const BENEFITS: [IconName, string, string][] = [
  ['tag', 'The cheapest way to split your list', 'Which store to buy each item at, delivery fees and minimum orders included.'],
  ['truck', 'Delivered and fewer-stops plans', 'Stay home, or save a trip for a little more.'],
  ['edit', 'Plans you can change', 'Move an item to another store and re-plan as you shop.'],
  ['receipt', 'Unlimited receipts', `Add a whole shop’s prices at once. Free includes ${FREE_RECEIPTS} a month.`],
];

function Benefits() {
  return (
    <ul className="list-none m-0 p-0 flex flex-col gap-3.5">
      {BENEFITS.map(([icon, title, body]) => (
        <li key={title} className="flex items-start gap-3">
          <span className="grid place-items-center rounded-[12px] bg-accent-wash text-accent-ink shrink-0" style={{ width: 38, height: 38 }}>
            <Icon name={icon} size={19} stroke={2.2} />
          </span>
          <span className="min-w-0">
            <span className="block font-bold text-[15px] leading-snug">{title}</span>
            <span className="block text-[13.5px] text-ink-soft leading-snug mt-0.5">{body}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function PlanChoice({ value, onChange }: { value: BillingInterval; onChange: (v: BillingInterval) => void }) {
  const options: { id: BillingInterval; label: string; price: string; per: string; note: string }[] = [
    { id: 'yearly', label: 'Yearly', price: PRO_PRICE.yearly, per: 'per year', note: `Save ${PRO_PRICE.yearlySaves}` },
    { id: 'monthly', label: 'Monthly', price: PRO_PRICE.monthly, per: 'per month', note: 'Cancel anytime' },
  ];
  return (
    <div role="radiogroup" aria-label="Billing" className="grid grid-cols-2 gap-2.5">
      {options.map((o) => {
        const on = value === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.id)}
            className="text-left rounded-[16px] flex flex-col"
            style={{
              padding: '12px 14px',
              background: on ? 'var(--accent-wash)' : 'var(--surface)',
              boxShadow: on ? 'inset 0 0 0 2px var(--accent)' : 'inset 0 0 0 1.5px var(--line)',
            }}
          >
            <span className={`text-[13px] font-extrabold ${on ? 'text-accent-ink' : 'text-ink-soft'}`}>{o.label}</span>
            <span className="font-mono text-[22px] font-bold tracking-[-0.03em] mt-0.5">{o.price}</span>
            <span className="text-[12.5px] text-ink-soft">{o.per}</span>
            <span className="text-[12.5px] font-bold text-accent-ink mt-1">{o.note}</span>
          </button>
        );
      })}
    </div>
  );
}

/** One line about the plan the person has. */
function planLine(plan: PlanInfo): string {
  if (plan.source === 'beta' && plan.until) return `Pro is free for you until ${planDate(plan.until)}. No card needed. After that your account moves to Free and keeps all your data.`;
  if (plan.source === 'open') return 'Everything in Pro is on for you, at no charge.';
  if (plan.cancel_at) return `Your plan is cancelled. Pro stays on until ${planDate(plan.cancel_at)}, then your account moves to Free and keeps all your data.`;
  if (plan.status === 'past_due') return 'Your last payment didn’t go through. Update your card to keep Pro.';
  if (plan.until) return `Billed ${plan.interval === 'yearly' ? 'yearly' : 'monthly'}. Renews on ${planDate(plan.until)}.`;
  return 'Pro is on for your account.';
}

type Phase = 'choose' | 'opening' | 'checkout' | 'confirming' | 'slow' | 'done' | 'failed';
const POLL_MS = 2000;
const POLL_TRIES = 30;

export default function ProSheet() {
  const app = useApp();
  const { user } = useAuth();
  const compare = useCompare();
  const { settings, updateSettings } = useSettings();
  const { plan, loading, canBuy } = usePlan();
  const play = isPlayBuild();
  const [topic, go] = (app.sheetTopic ?? '').split(':');
  const [interval, setInterval_] = useState<BillingInterval>(topic === 'monthly' ? 'monthly' : 'yearly');
  const [phase, setPhase] = useState<Phase>(() =>
    // Paid already and closed the sheet before Pro came on: never offer to pay again.
    user && canBuy && paymentPending(user.id) ? 'slow' : 'choose',
  );
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const close = useCallback(() => app.openSheet(null), [app]);

  // Paid: Paddle tells the database within seconds; read the plan until it says Pro.
  const confirm = useCallback(async () => {
    setPhase('confirming');
    for (let i = 0; i < POLL_TRIES; i++) {
      const p = await refreshPlan();
      if (p?.source === 'subscription') {
        // What they paid for lives under Compare prices, which starts off outside live cities.
        const f = settingsRef.current.features;
        updateSettings({ features: { ...f, whereToBuy: true, receipts: true } });
        if (live.current) setPhase('done');
        return;
      }
      // Closed meanwhile: carry on, so the app unlocks behind the sheet.
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    if (live.current) setPhase('slow');
  }, [updateSettings]);

  const buy = useCallback(async () => {
    if (!plan?.checkout || !user) return;
    setPhase('opening');
    // The plan on this device can be old: read it first, so no one with Pro pays again.
    const fresh = await refreshPlan();
    if (!live.current) return;
    if (!fresh || fresh.pro || !fresh.checkout) {
      setPhase(fresh ? 'choose' : 'failed');
      return;
    }
    if (paymentPending(user.id)) {
      setPhase('slow');
      return;
    }
    track('checkout_opened', { interval });
    const opened = await openCheckout(fresh.checkout, interval, { id: user.id, email: user.email }, {
      completed: () => {
        markPaid(user.id);
        track('checkout_completed', { interval });
        void confirm();
      },
      closed: () => setPhase((p) => (p === 'checkout' ? 'choose' : p)),
      error: () => setPhase((p) => (p === 'checkout' ? 'failed' : p)),
    });
    if (live.current) setPhase((p) => (p === 'opening' ? (opened ? 'checkout' : 'failed') : p));
  }, [plan, user, interval, confirm]);

  // From the landing page's "Get Pro": straight to the checkout, once.
  const started = useRef(false);
  useEffect(() => {
    if (go !== 'go' || started.current || !canBuy || phase !== 'choose') return;
    started.current = true;
    void buy();
  }, [go, canBuy, buy, phase]);

  if (phase === 'done') {
    const own = !compare.isLive;
    return (
      <Sheet
        open
        onClose={close}
        title="Welcome to Pro"
        footer={
          <Btn
            full
            size="lg"
            onClick={() => {
              close();
              app.tab(own ? 'stores' : 'lists');
            }}
          >
            {own ? 'Add your stores' : 'Go to my list'}
          </Btn>
        }
      >
        <p className="m-0 text-[15px] leading-relaxed text-ink-soft">
          {own
            ? 'Start with the stores you shop at. Then add a few prices, or a receipt, and tap Where to buy on your list to see the cheapest way to split it.'
            : 'Open a list and tap Where to buy to see the cheapest way to split it.'}{' '}
          Your receipt is on its way by email.
        </p>
      </Sheet>
    );
  }

  if (phase === 'confirming' || phase === 'slow') {
    return (
      <Sheet open onClose={close} title={phase === 'slow' ? 'Payment received' : 'Turning on Pro…'}>
        <p role="status" className="m-0 text-[15px] leading-relaxed text-ink-soft">
          {phase === 'slow'
            ? 'Your payment went through and Pro will turn on shortly. You can close this and keep using the app. You won’t be charged twice.'
            : 'Your payment went through. This takes a few seconds.'}
        </p>
        {phase === 'slow' && (
          <div className="mt-4">
            <Btn full variant="ghost" onClick={() => void confirm()}>
              Check again
            </Btn>
          </div>
        )}
      </Sheet>
    );
  }

  if (loading) {
    return (
      <Sheet open onClose={close} title="SpendLess Pro">
        <div aria-busy="true" aria-label="Loading" className="flex flex-col gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton rounded-[14px]" style={{ height: 44 }} />
          ))}
        </div>
      </Sheet>
    );
  }

  const portal = plan?.source === 'subscription' ? portalUrl(plan) : null;
  const footer = canBuy ? (
    <div className="flex flex-col gap-2">
      {phase === 'failed' && (
        <div role="alert" className="rounded-[14px] bg-danger-wash text-danger text-[13.5px] font-semibold leading-snug" style={{ padding: '10px 14px' }}>
          The checkout didn’t open. Check your connection, turn off any ad blocker for this site, and try again.
        </div>
      )}
      <Btn full size="lg" onClick={() => void buy()} disabled={phase === 'opening' || phase === 'checkout' || !compare.online}>
        {!compare.online ? 'Connect to get Pro' : phase === 'opening' ? 'Opening checkout…' : phase === 'failed' ? 'Try again' : 'Get Pro'}
      </Btn>
      <p className="m-0 text-center text-[12.5px] text-ink-soft leading-snug">
        Renews automatically until you cancel. Taxes may apply. Payments are handled by Paddle.{' '}
        <a href="/terms" target="_blank" rel="noopener" className="underline">
          Terms
        </a>{' '}
        ·{' '}
        <a href="/refund" target="_blank" rel="noopener" className="underline">
          Refunds
        </a>
      </p>
    </div>
  ) : portal ? (
    <a
      href={portal}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center justify-center gap-2 rounded-btn bg-surface shadow-[inset_0_0_0_1.5px_var(--line)] font-bold text-[15px] text-ink no-underline"
      style={{ minHeight: 48 }}
    >
      Manage plan and invoices
      <Icon name="arrowR" size={16} stroke={2.4} />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  ) : undefined;

  return (
    <Sheet open onClose={close} title="SpendLess Pro" footer={footer}>
      <div className="flex flex-col gap-5">
        {plan?.pro && <p className="m-0 text-[14.5px] leading-relaxed rounded-[16px] bg-accent-wash" style={{ padding: '12px 14px' }}>{planLine(plan)}</p>}
        {!plan && <p className="m-0 text-[14.5px] leading-relaxed text-ink-soft">Your plan couldn’t be loaded. Check your connection and open this again.</p>}
        {canBuy && <PlanChoice value={interval} onChange={setInterval_} />}
        <Benefits />
        {canBuy && !compare.isLive && (
          <p className="m-0 text-[13.5px] text-ink-soft leading-relaxed">
            Where to buy compares the stores and prices you add. In Karachi, shared store prices are included too.
          </p>
        )}
        {play && plan && !plan.pro && <p className="m-0 text-[13.5px] text-ink-soft leading-relaxed">You’re on the Free plan. Accounts with Pro have all of this here too.</p>}
      </div>
    </Sheet>
  );
}
