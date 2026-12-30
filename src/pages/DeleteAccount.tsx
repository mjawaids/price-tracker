import { InfoPage, InfoSection, infoLink } from '../components/InfoPage';
import { Btn } from '../components/ui';
import { DELETE_ACCOUNT_EMAIL } from '../lib/links';

// Google Play requires a way to delete the account in the app (Profile → Account) and at a
// public address (this page, given in the Play Console). What we do when a request comes in:
// docs/deployment.md, "Account deletion requests".
export default function DeleteAccount() {
  return (
    <InfoPage
      title="Delete your account"
      intro="You can have your SpendLess account and the data stored with it deleted at any time. This covers accounts made on the website and in the Android app."
      description="How to delete your SpendLess account and data: email support@ibexoft.com from your sign-in address. Deletion is completed within 30 days."
      support="delete_page"
    >
      <InfoSection title="How to ask">
        <ol className="m-0 pl-5 space-y-2 list-decimal marker:text-accent marker:font-bold">
          <li>
            Email{' '}
            <a href={DELETE_ACCOUNT_EMAIL.href} className={infoLink}>
              {DELETE_ACCOUNT_EMAIL.address}
            </a>{' '}
            from the address you sign in with. We use it to find your account.
          </li>
          <li>Use the subject “{DELETE_ACCOUNT_EMAIL.subject}”.</li>
          <li>We delete the account within 30 days and confirm by email.</li>
        </ol>
        <Btn full size="lg" icon="mail" onClick={() => (window.location.href = DELETE_ACCOUNT_EMAIL.href)}>
          Email a deletion request
        </Btn>
        <p className="m-0">
          One sign-in can be used for several Ibexoft apps. If you use another one with the same email address and want to keep it, say so in your email and we will delete only your SpendLess data.
        </p>
      </InfoSection>
      <InfoSection title="What is deleted">
        <ul className="m-0 pl-5 space-y-2 list-disc marker:text-accent">
          <li>Your name, email address, photo and sign-in details</li>
          <li>Your lists and everything on them</li>
          <li>The stores, products and prices you added, including the prices you shared</li>
          <li>Your usual products, plans, invite link and reminder settings</li>
          <li>Your entry on the SpendLess email list</li>
        </ul>
      </InfoSection>
      <InfoSection title="What is kept">
        <ul className="m-0 pl-5 space-y-2 list-disc marker:text-accent">
          <li>
            If you bought SpendLess Pro, Paddle, our Merchant of Record, keeps its order and tax records for as long as the law requires. Cancel an active subscription before you ask for deletion.
          </li>
          <li>A shop you suggested that became a shared shop stays, without your name or account.</li>
          <li>Usage statistics that do not contain your name or email address, until they expire.</li>
        </ul>
      </InfoSection>
      <InfoSection title="Delete some data only">
        <p className="m-0">You can delete a list, a store, a product or a price in the app yourself, without deleting your account.</p>
      </InfoSection>
    </InfoPage>
  );
}
