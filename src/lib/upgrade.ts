// Links from the landing page (ibexoft.com) into sign-up and the Pro checkout:
//   /?auth=signup                → the sign-in screen on "Create account"
//   /get-pro?plan=yearly|monthly → the same, then the Pro checkout
// Buying has its own path so an Android app that opens links to the home page never
// receives it. The choice is kept on the device for a day, so it survives the Google
// redirect and the confirmation email (same browser), and is used once. Someone already
// signed in goes straight to the checkout. The Play app ignores it (src/lib/playBuild.ts).
import { isPlayBuild } from './playBuild';

export type BillingInterval = 'monthly' | 'yearly';

const KEY = 'spendless-upgrade';
const TTL_MS = 24 * 60 * 60 * 1000;

let signup = false;

/** Read the link and take it out of the address bar (`/get-pro` becomes `/`). Run before React renders. */
export function captureUpgrade(): void {
  try {
    const url = new URL(window.location.href);
    const p = url.searchParams;
    const wantsPro = url.pathname.replace(/\/$/, '') === '/get-pro';
    if (!wantsPro && !p.has('auth')) return;
    signup = wantsPro || p.get('auth') === 'signup';
    if (wantsPro && !isPlayBuild()) {
      // Back from Google or the confirmation email there's no plan: keep the one chosen.
      const plan = p.get('plan') ?? pendingUpgrade();
      const interval: BillingInterval = plan === 'monthly' ? 'monthly' : 'yearly';
      localStorage.setItem(KEY, JSON.stringify({ interval, at: Date.now() }));
    }
    p.delete('auth');
    if (wantsPro) p.delete('plan');
    window.history.replaceState(window.history.state, '', (wantsPro ? '/' : url.pathname) + url.search + url.hash);
  } catch {
    /* storage or history unavailable */
  }
}

/** Opened to create an account: the sign-in screen starts on "Create account". */
export const wantsSignup = () => signup || !!pendingUpgrade();

/** The plan someone came to buy, while it's recent. */
export function pendingUpgrade(): BillingInterval | null {
  if (isPlayBuild()) return null;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const { interval, at } = JSON.parse(raw) as { interval?: unknown; at?: unknown };
    if ((interval !== 'monthly' && interval !== 'yearly') || typeof at !== 'number' || Date.now() - at > TTL_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return interval;
  } catch {
    return null;
  }
}

/**
 * Where Google and the confirmation email return someone who came to buy: `/get-pro`, not
 * the home page, which a phone with the Android app would open in the app. null = the
 * usual place. Must be in Supabase's Redirect URLs (docs/deployment.md, "SpendLess Pro").
 */
export const upgradeReturnUrl = (): string | null => (pendingUpgrade() ? `${window.location.origin}/get-pro` : null);

export function clearUpgrade(): void {
  signup = false;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}
