import { useState } from 'react';
import { InfoPage, InfoSection, infoLink } from '../components/InfoPage';
import { Icon } from '../components/ui';
import { supportUrl } from '../lib/links';
import { FREE_RECEIPTS, PRO_PRICE } from '../lib/plan';
import type { BillingInterval } from '../lib/upgrade';

// Prices and limits come from src/lib/plan.ts. List only what the app does today.
const ROWS: [string, string | boolean, string | boolean][] = [
  ['Shopping lists, sorted by aisle', 'Unlimited', 'Unlimited'],
  ['Works offline and syncs', true, true],
  ['Still-to-buy reminders', true, true],
  ['Shared city prices (Karachi)', true, true],
  ['Your own stores and prices', true, true],
  ['Best single store for your list', true, true],
  ['Cheapest split across stores', 'Shows the amount you’d save', 'Full plan'],
  ['Delivered and fewer-stops plans', false, true],
  ['Edit and re-plan as you shop', false, true],
  ['Receipts added', `${FREE_RECEIPTS} a month`, 'Unlimited'],
];

const FAQ: [string, string][] = [
  ['How much does SpendLess Pro cost?', `SpendLess Pro costs ${PRO_PRICE.monthly} per month or ${PRO_PRICE.yearly} per year. The yearly plan works out at about ${PRO_PRICE.yearlyPerMonth} per month, which saves ${PRO_PRICE.yearlySaves}. Taxes may apply at checkout.`],
  ['Can I use SpendLess for free?', `Yes. The Free plan has unlimited lists, offline use, reminders, the best single store for your list and ${FREE_RECEIPTS} receipts a month. No card is needed.`],
  ['Does it work outside Karachi?', 'Yes. Lists work everywhere. Shared store prices are live in Karachi. In other cities, Where to buy compares the stores and prices you add.'],
  ['Can I cancel anytime?', 'Yes. Pro stays active until the end of the period you paid for. Your account then moves to Free and keeps all your data.'],
  ['I joined during the beta. What changes?', 'Accounts created before Pro went on sale have Pro free for 12 months from that date, with no card needed. They then move to Free and keep all their data.'],
];

function Cell({ v }: { v: string | boolean }) {
  if (typeof v === 'string') return <>{v}</>;
  return v ? (
    <>
      <Icon name="check" size={18} stroke={2.8} color="var(--accent-ink)" />
      <span className="sr-only">Included</span>
    </>
  ) : (
    <>
      <span aria-hidden>–</span>
      <span className="sr-only">Not included</span>
    </>
  );
}

export default function Pricing() {
  const [interval, setInterval_] = useState<BillingInterval>('yearly');
  const yearly = interval === 'yearly';
  const button = 'flex items-center justify-center rounded-btn font-bold text-[16px] no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]';
  return (
    <InfoPage
      title="Pricing"
      intro="Make your lists for free. Get Pro to see the cheapest way to split them across your stores."
      description={`SpendLess is free for shopping lists. Pro costs ${PRO_PRICE.monthly} per month or ${PRO_PRICE.yearly} per year and adds full Where to buy plans and unlimited receipts.`}
      support="pricing_page"
    >
      <div className="grid gap-4 md:grid-cols-2">
        <section aria-labelledby="free" className="bg-surface rounded-card shadow-card p-6 flex flex-col">
          <h2 id="free" className="m-0 font-display font-bold text-xl">
            Free
          </h2>
          <div className="font-mono text-4xl font-bold tracking-[-0.04em] mt-3">$0</div>
          <p className="mt-2 mb-6 text-[15px] text-ink-soft leading-relaxed">Unlimited lists that work offline, and the best single store for each one.</p>
          <div className="flex-1" />
          <a href="/?auth=signup" className={`${button} bg-paper text-ink shadow-[inset_0_0_0_1.5px_var(--line)]`} style={{ minHeight: 52 }}>
            Start free
          </a>
        </section>
        <section aria-labelledby="pro" className="bg-surface rounded-card shadow-[inset_0_0_0_2px_var(--accent)] p-6 flex flex-col">
          <h2 id="pro" className="m-0 font-display font-bold text-xl text-accent-ink">
            Pro
          </h2>
          <div className="mt-3">
            <span className="font-mono text-4xl font-bold tracking-[-0.04em]">{PRO_PRICE[interval]}</span>
            <span className="text-ink-soft"> per {yearly ? 'year' : 'month'}</span>
          </div>
          <div role="radiogroup" aria-label="Billing" className="mt-4 grid grid-cols-2 gap-1 rounded-full bg-paper p-1 shadow-[inset_0_0_0_1px_var(--line)]">
            {(['yearly', 'monthly'] as const).map((id) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={interval === id}
                onClick={() => setInterval_(id)}
                className={`rounded-full text-[14px] font-bold ${interval === id ? 'bg-ink text-paper' : 'text-ink-soft'}`}
                style={{ minHeight: 44 }}
              >
                {id === 'yearly' ? `Yearly, save ${PRO_PRICE.yearlySaves}` : 'Monthly'}
              </button>
            ))}
          </div>
          <p className="mt-3 mb-6 text-[15px] text-ink-soft leading-relaxed">Full Where to buy plans with delivery fees counted, and unlimited receipts.</p>
          <div className="flex-1" />
          <a href={`/get-pro?plan=${interval}`} className={`${button} bg-accent text-accent-on`} style={{ minHeight: 52 }}>
            Get Pro
          </a>
        </section>
      </div>

      <InfoSection title="Compare plans">
        <table className="w-full text-left text-[14.5px] border-collapse">
          <thead>
            <tr className="text-ink">
              <th scope="col" className="py-2 pr-3 font-bold">
                Feature
              </th>
              <th scope="col" className="py-2 pr-3 font-bold w-[27%]">
                Free
              </th>
              <th scope="col" className="py-2 font-bold w-[24%]">
                Pro
              </th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(([name, free, pro]) => (
              <tr key={name} className="border-t border-line align-top">
                <th scope="row" className="py-3 pr-3 font-semibold text-ink">
                  {name}
                </th>
                <td className="py-3 pr-3">
                  <Cell v={free} />
                </td>
                <td className="py-3">
                  <Cell v={pro} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </InfoSection>

      <InfoSection title="Billing">
        <p className="m-0">
          Payments are handled by Paddle, our Merchant of Record. Pro renews automatically each month or year until you cancel. See our{' '}
          <a href="/refund" className={infoLink}>
            Refund Policy
          </a>{' '}
          and{' '}
          <a href="/terms" className={infoLink}>
            Terms
          </a>
          .
        </p>
      </InfoSection>

      <InfoSection title="Questions">
        {FAQ.map(([q, a]) => (
          <div key={q}>
            <h3 className="m-0 text-[16px] font-bold text-ink">{q}</h3>
            <p className="m-0 mt-1">{a}</p>
          </div>
        ))}
        <p className="m-0">
          Something else?{' '}
          <a href={supportUrl('pricing_page')} target="_blank" rel="noopener" className={infoLink}>
            Contact us
          </a>
          .
        </p>
      </InfoSection>
    </InfoPage>
  );
}
