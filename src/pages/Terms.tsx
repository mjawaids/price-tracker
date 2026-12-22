import { InfoPage, InfoSection, infoLink } from '../components/InfoPage';
import { TERMS_DATE } from '../lib/plan';
import { isPlayBuild } from '../lib/playBuild';

export default function Terms() {
  // The Play app has no links that lead to a checkout.
  const play = isPlayBuild();
  return (
    <InfoPage
      title="Terms & Conditions"
      intro="The rules for using SpendLess, and how the paid plan works."
      description="SpendLess Terms & Conditions: accounts, the Free and Pro plans, payment, renewal, cancellation, shared prices and liability."
      support="terms_page"
    >
      <p className="m-0 text-sm text-ink-soft">Effective date: {TERMS_DATE}</p>
      <InfoSection title="1. About SpendLess">
        <p className="m-0">
          SpendLess (https://spendless.ibexoft.com) is a shopping list and price comparison app owned and operated by Muhammad Jawaid Shamshad, trading as Ibexoft. By using SpendLess, you agree to these Terms.
        </p>
      </InfoSection>
      <InfoSection title="2. Your account">
        <p className="m-0">Provide accurate information when you sign up and keep your login details secure. You are responsible for activity on your account.</p>
      </InfoSection>
      <InfoSection title="3. Free and Pro plans">
        <p className="m-0">
          SpendLess has a Free plan and a paid Pro plan. The features and limits of each plan are shown on the Pricing page. We may improve or change features over time. If we remove a main Pro feature, you may cancel and your access continues until the end of the period you paid for.
        </p>
      </InfoSection>
      <InfoSection title="4. Payment and renewal">
        <p className="m-0">
          Pro is sold by Paddle, our Merchant of Record. Paddle handles payment, taxes and receipts, and its{' '}
          {play ? (
            'Buyer Terms'
          ) : (
            <a href="https://www.paddle.com/legal/buyer-terms" target="_blank" rel="noopener noreferrer" className={infoLink}>
              Buyer Terms
            </a>
          )}{' '}
          also apply to your purchase.
        </p>
        <p className="m-0">
          Pro renews automatically each month or year, at the price shown at checkout, until you cancel. We will tell you by email before a price change affects your subscription, and you can cancel before it takes effect.
        </p>
      </InfoSection>
      <InfoSection title="5. Cancellation and refunds">
        <p className="m-0">You can cancel at any time. Pro stays active until the end of the period you paid for, and your account then moves to the Free plan with your data kept.</p>
        <p className="m-0">
          Payments are non-refundable, except where the law gives you a right to a refund or a material defect prevents you from using Pro. The{' '}
          {play ? (
            'Refund Policy'
          ) : (
            <a href="/refund" className={infoLink}>
              Refund Policy
            </a>
          )}{' '}
          explains how to ask. Nothing in these Terms limits your statutory consumer rights.
        </p>
      </InfoSection>
      <InfoSection title="6. Accounts created during the beta">
        <p className="m-0">
          Accounts created before Pro went on sale receive Pro free of charge for 12 months from that date. No payment details are needed. After 12 months the account moves to the Free plan and keeps its data. This offer applies to the original account and cannot be transferred or exchanged for money.
        </p>
      </InfoSection>
      <InfoSection title="7. Prices and savings">
        <p className="m-0">
          Prices in SpendLess are added by you, by other users or from store websites. Stores can change prices at any time, so totals and savings are estimates. The store’s own price at the time you buy is the one that applies. SpendLess does not sell groceries and is not affiliated with the stores shown unless we say so.
        </p>
      </InfoSection>
      <InfoSection title="8. Prices you share">
        <p className="m-0">
          Prices you add at shared stores may be shown to other users without your name, as our Privacy Policy explains. You allow us to store and display them for that purpose. Add only prices you believe are correct.
        </p>
      </InfoSection>
      <InfoSection title="9. Acceptable use">
        <p className="m-0">
          Do not misuse SpendLess. This includes breaking the law, adding false prices, attempting to access other accounts, disrupting the service, or copying its price data in bulk. We may suspend an account that does so.
        </p>
      </InfoSection>
      <InfoSection title="10. Liability">
        <p className="m-0">
          SpendLess is provided “as is”. To the extent the law allows, we are not liable for indirect, incidental or consequential losses, including differences between a price shown in SpendLess and a price charged by a store.
        </p>
      </InfoSection>
      <InfoSection title="11. Changes and contact">
        <p className="m-0">We may update these Terms and will show the new effective date here. We will tell you by email or in the app about important changes. Contact us at support@ibexoft.com.</p>
      </InfoSection>
    </InfoPage>
  );
}
