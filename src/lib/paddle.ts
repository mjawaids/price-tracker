// Paddle's checkout (Paddle.js v2), an overlay on top of the app. Paddle is the merchant
// of record: the card form, tax and receipts are theirs, and no card data touches
// SpendLess. Paddle requires its script to come from its own CDN, so it's loaded only when
// someone opens the checkout, never in the Play app (docs: CLAUDE.md, Dependencies).
//
// Paying doesn't unlock anything by itself: Paddle's webhook tells the database
// (netlify/edge-functions/paddle.ts → spendless.paddle_event), and the app reads the plan
// again until it says Pro. `custom_data.user_id` is how the subscription finds the account.
import type { CheckoutConfig } from './plan';
import { isPlayBuild } from './playBuild';
import type { BillingInterval } from './upgrade';

const SRC = 'https://cdn.paddle.com/paddle/v2/paddle.js';
const LOAD_TIMEOUT_MS = 15_000;

interface PaddleEvent {
  name?: string;
}
interface PaddleJs {
  Environment: { set: (env: 'sandbox') => void };
  Initialize: (o: { token: string; eventCallback: (e: PaddleEvent) => void }) => void;
  Checkout: {
    open: (o: {
      items: { priceId: string; quantity: number }[];
      customData: Record<string, string>;
      customer?: { email: string };
      settings: { displayMode: 'overlay'; theme: 'light'; allowLogout: boolean };
    }) => void;
  };
}
declare global {
  interface Window {
    Paddle?: PaddleJs;
  }
}

let loading: Promise<PaddleJs> | null = null;
let onEvent: (name: string) => void = () => undefined;

function load(config: CheckoutConfig): Promise<PaddleJs> {
  loading ??= new Promise<PaddleJs>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = (why: string) => {
      script.remove();
      reject(new Error(why));
    };
    const timer = setTimeout(() => fail('timeout'), LOAD_TIMEOUT_MS);
    script.src = SRC;
    script.async = true;
    script.onerror = () => {
      clearTimeout(timer);
      fail('blocked or offline');
    };
    script.onload = () => {
      clearTimeout(timer);
      const paddle = window.Paddle;
      if (!paddle) return fail('no Paddle');
      try {
        if (config.environment === 'sandbox') paddle.Environment.set('sandbox');
        paddle.Initialize({ token: config.token, eventCallback: (e) => e.name && onEvent(e.name) });
        resolve(paddle);
      } catch (error) {
        fail(error instanceof Error ? error.message : 'init failed');
      }
    };
    document.head.appendChild(script);
  }).catch((error) => {
    loading = null; // so "Try again" loads it again
    throw error;
  });
  return loading;
}

/** Opens the checkout. Resolves once it's opening; false when Paddle couldn't be loaded. */
export async function openCheckout(
  config: CheckoutConfig,
  interval: BillingInterval,
  user: { id: string; email?: string },
  on: { completed: () => void; closed: () => void; error: () => void },
): Promise<boolean> {
  if (isPlayBuild()) return false;
  try {
    const paddle = await load(config);
    onEvent = (name) => {
      if (name === 'checkout.completed') on.completed();
      else if (name === 'checkout.closed') on.closed();
      else if (name === 'checkout.error') on.error();
    };
    paddle.Checkout.open({
      items: [{ priceId: config[interval], quantity: 1 }],
      customData: { app: 'spendless', user_id: user.id },
      ...(user.email ? { customer: { email: user.email } } : {}),
      settings: { displayMode: 'overlay', theme: 'light', allowLogout: false },
    });
    return true;
  } catch (error) {
    console.error('Checkout did not open:', error instanceof Error ? error.message : 'unknown error');
    return false;
  }
}
