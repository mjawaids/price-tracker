// Outbound links. UTM tags tell us (on ibexoft.com) where in SpendLess a visit came from.

import { isPlayBuild } from './playBuild';

const IBEXOFT = 'https://ibexoft.com';
/** Support by email: inside the Google Play app (see supportUrl) and to delete an account. */
const SUPPORT_EMAIL = 'support@ibexoft.com';

const tagged = (url: string, campaign: string, content: string): string => {
  const params = new URLSearchParams({
    utm_source: 'spendless',
    utm_medium: 'referral',
    utm_campaign: campaign,
    utm_content: content,
  });
  return `${url}?${params.toString()}`;
};

/** Where the support link was clicked; becomes `utm_content`. */
export type SupportPlacement = 'auth' | 'site_footer' | 'app_profile' | 'pricing_page' | 'refund_page' | 'terms_page' | 'delete_page' | 'bot_page';

/**
 * The support page; inside the Google Play app an email instead, because ibexoft.com leads
 * to pages that sell Pro (src/lib/playBuild.ts).
 */
export const supportUrl = (placement: SupportPlacement): string =>
  isPlayBuild() ? `mailto:${SUPPORT_EMAIL}?subject=SpendLess` : tagged(`${IBEXOFT}/contact`, 'support', placement);

/** Where the privacy policy link was clicked; becomes `utm_content`. */
export type PrivacyPlacement = 'auth' | 'page_nav' | 'bot_page';

/**
 * The Ibexoft privacy policy, which covers SpendLess: the app has no policy of its own, and
 * the old /privacy address redirects there (public/_redirects). Open it in a new tab. Inside
 * the Google Play app, view=app asks for the text alone, without the site menu that leads to
 * pages that sell Pro (src/lib/playBuild.ts).
 */
export const privacyUrl = (placement: PrivacyPlacement): string =>
  tagged(`${IBEXOFT}/privacy-policy/`, 'legal', placement) + (isPlayBuild() ? '&view=app' : '');

/** Asks for the account to be deleted (/delete-account): sent from the sign-in address, so we know whose it is. */
export const DELETE_ACCOUNT_EMAIL = {
  address: SUPPORT_EMAIL,
  subject: 'SpendLess account deletion request',
  href: `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('SpendLess account deletion request')}`,
} as const;

/**
 * A store's website, tagged as a SpendLess referral — or null unless it's a
 * plain http(s) URL (never `javascript:` or anything else from stored data).
 */
export const storeLink = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    u.searchParams.set('utm_source', 'spendless');
    u.searchParams.set('utm_medium', 'referral');
    u.searchParams.set('utm_campaign', 'where_to_buy');
    return u.toString();
  } catch {
    return null;
  }
};
