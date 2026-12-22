import { InfoPage, InfoSection, infoLink } from '../components/InfoPage';
import { supportUrl } from '../lib/links';
import { TERMS_DATE } from '../lib/plan';

export default function Refund() {
  return (
    <InfoPage
      title="Refund Policy"
      intro="Payments for SpendLess Pro are non-refundable. You can cancel at any time and keep Pro until the end of the period you paid for."
      description="SpendLess Pro payments are non-refundable. Cancel anytime and keep access until the end of the paid period. Statutory rights and material defects are excepted."
      support="refund_page"
    >
      <p className="m-0 text-sm text-ink-soft">Effective date: {TERMS_DATE}</p>
      <InfoSection title="Try it before you pay">
        <p className="m-0">The Free plan has no time limit and needs no card, so you can see how SpendLess works for you before you subscribe.</p>
      </InfoSection>
      <InfoSection title="Cancelling">
        <p className="m-0">
          Cancel from Profile, SpendLess Pro, Manage plan and invoices, or from the link in your Paddle receipt. You are not charged again. Pro stays active until the end of the current period, and your account then moves to the Free plan with your data kept.
        </p>
      </InfoSection>
      <InfoSection title="When a refund applies">
        <ul className="m-0 pl-5 space-y-2 list-disc marker:text-accent">
          <li>The law gives you the right to one. For example, consumers in the EU and UK can generally withdraw within 14 days of purchase, subject to the conditions the law sets for digital services.</li>
          <li>A material defect prevents you from using Pro and we cannot fix it.</li>
        </ul>
        <p className="m-0">Nothing in this policy limits your statutory consumer rights.</p>
      </InfoSection>
      <InfoSection title="How to ask">
        <p className="m-0">
          Paddle, our Merchant of Record, handles payments and issues refunds. Reply to your Paddle receipt or{' '}
          <a href={supportUrl('refund_page')} target="_blank" rel="noopener" className={infoLink}>
            contact us
          </a>{' '}
          with your order number and the reason.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
