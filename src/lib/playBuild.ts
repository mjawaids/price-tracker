// The Google Play app is a Trusted Web Activity: a thin Android shell that opens this
// same site full screen in Chrome. Google Play lets an app be "consumption-only": people
// can use a plan they bought elsewhere, but the app may not sell digital goods or link to
// anything that leads to another checkout. So inside it there are no prices, no upgrade
// buttons and no links to pages that lead to one (ibexoft.com included, except its privacy
// policy as text only: privacyUrl in links.ts). A plan bought on
// the website still works there: it belongs to the account, not the device.
//
// How the app is recognised:
// - It opens `/?source=play` (its start URL), or Chrome names it in the referrer. That
//   sets a flag for this session, which survives the Google sign-in redirect.
// - A tap on a notification opens the app without either. So the device also remembers
//   that it has the Play app, and that counts only in an app window on Android: the same
//   person's Chrome tabs share this storage and still get the normal website.

/** The Android app's package name and start URL (they must match its TWA manifest). */
export const PLAY_PACKAGE_ID = 'com.ibexoft.spendless';
const SESSION_KEY = 'spendless-play';
const DEVICE_KEY = 'spendless-play-device';

let cached: boolean | null = null;

function read(storage: () => Storage, key: string): boolean {
  try {
    return storage().getItem(key) === '1';
  } catch {
    return false;
  }
}

function write(storage: () => Storage, key: string): void {
  try {
    storage().setItem(key, '1');
  } catch {
    /* storage unavailable: `cached` still covers this page load */
  }
}

const inAndroidAppWindow = () =>
  /Android/i.test(navigator.userAgent) &&
  ['standalone', 'fullscreen', 'minimal-ui'].some((m) => window.matchMedia?.(`(display-mode: ${m})`).matches);

/** Call once at startup, before anything renders or changes the address. */
export function initPlayBuild(): void {
  if (cached !== null || typeof window === 'undefined') return;
  const opened =
    new URLSearchParams(window.location.search).get('source') === 'play' ||
    document.referrer.startsWith(`android-app://${PLAY_PACKAGE_ID}`);
  if (opened) {
    write(() => sessionStorage, SESSION_KEY);
    if (/Android/i.test(navigator.userAgent)) write(() => localStorage, DEVICE_KEY);
  }
  cached = opened || read(() => sessionStorage, SESSION_KEY) || (read(() => localStorage, DEVICE_KEY) && inAndroidAppWindow());
}

/** True inside the Google Play app, never on the website. */
export function isPlayBuild(): boolean {
  if (cached === null) initPlayBuild();
  return cached === true;
}
