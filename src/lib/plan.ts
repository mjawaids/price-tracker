// The person's plan (Free or Pro), read from spendless.my_plan(). A module store like
// src/lib/push.ts. The last answer is kept per account on the device, so Pro keeps
// working offline. The database decides: it enforces the Free receipt limit itself
// (migration 20261222090000_pro_plan.sql). Where to buy is worked out on the device, so
// what Free shows of a plan is decided here and in PlanScreen.
//
// Until the owner opens sales (billing_settings.sales_opened_at) everyone's `source` is
// 'open': nothing is limited and nothing is for sale.
import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';
import { isPlayBuild } from './playBuild';

/** Shown in the app and on /pricing; they must match the two prices in Paddle. */
export const PRO_PRICE = { monthly: '$3.99', yearly: '$29.99', yearlyPerMonth: '$2.50', yearlySaves: '37%' } as const;
export const FREE_RECEIPTS = 3;
/** Effective date of /terms and /refund: the day this version goes live. */
export const TERMS_DATE = 'December 23, 2026';

/** What the Paddle checkout needs (public values). */
export interface CheckoutConfig {
  environment: 'sandbox' | 'production';
  token: string;
  monthly: string;
  yearly: string;
  /** Where members change their card, cancel and find invoices. */
  portal: string;
}

export interface PlanInfo {
  pro: boolean;
  /** Why it's Pro: sales aren't open yet, a paid plan, or a beta account's free year. null = Free. */
  source: 'open' | 'subscription' | 'beta' | null;
  until: string | null;
  status: 'active' | 'trialing' | 'past_due' | null;
  interval: 'monthly' | 'yearly' | null;
  cancel_at: string | null;
  receipts_used: number;
  receipts_limit: number;
  resets_at: string;
  checkout: CheckoutConfig | null;
}

interface State {
  status: 'idle' | 'loading' | 'ready' | 'failed';
  plan: PlanInfo | null;
}

const cacheKey = (uid: string) => `spendless-plan:${uid}`;
const paidKey = (uid: string) => `spendless-paid:${uid}`;
/** How long a finished payment keeps the checkout closed while Paddle's event is on its way. */
const PAID_MS = 24 * 60 * 60 * 1000;
/** Coming back to the app reads the plan again after this long. */
const STALE_MS = 5 * 60 * 1000;

let state: State = { status: 'idle', plan: null };
let account: string | null = null;
let readAt = 0;
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => state;

function isPlan(v: unknown): v is PlanInfo {
  const p = v as PlanInfo | null;
  return !!p && typeof p === 'object' && typeof p.pro === 'boolean' && typeof p.receipts_used === 'number' && typeof p.resets_at === 'string';
}

function cached(uid: string): PlanInfo | null {
  try {
    const p: unknown = JSON.parse(localStorage.getItem(cacheKey(uid)) ?? 'null');
    if (!isPlan(p)) return null;
    // Kept answers age: a beta year that ended, a new month's receipts.
    if (p.source === 'beta' && p.until && Date.parse(p.until) < Date.now()) return { ...p, pro: false, source: null, until: null };
    if (Date.parse(p.resets_at) < Date.now()) return { ...p, receipts_used: 0 };
    return p;
  } catch {
    return null;
  }
}

/** Read the plan again (after paying, saving a receipt, or coming back online). */
export async function refreshPlan(): Promise<PlanInfo | null> {
  const uid = account;
  if (!uid) return null;
  readAt = Date.now();
  try {
    const { data, error } = await supabase.rpc('my_plan');
    if (error) throw error;
    if (!isPlan(data)) throw new Error('unexpected answer');
    if (uid !== account) return null;
    try {
      localStorage.setItem(cacheKey(uid), JSON.stringify(data));
      if (data.source === 'subscription') localStorage.removeItem(paidKey(uid));
    } catch {
      /* storage unavailable */
    }
    set({ status: 'ready', plan: data });
    return data;
  } catch (error) {
    if (uid !== account) return null;
    console.error('Could not read the plan:', (error as { code?: string }).code ?? (error instanceof Error ? error.message : 'unknown error'));
    set({ status: state.plan ? 'ready' : 'failed', plan: state.plan });
    return null;
  }
}

const refreshIfStale = () => {
  if (document.visibilityState === 'visible' && Date.now() - readAt > STALE_MS) void refreshPlan();
};
const refreshNow = () => void refreshPlan();

/** On sign-in; returns the clean-up. */
export function startPlan(uid: string): () => void {
  account = uid;
  const kept = cached(uid);
  set({ status: kept ? 'ready' : 'loading', plan: kept });
  void refreshPlan();
  document.addEventListener('visibilitychange', refreshIfStale);
  window.addEventListener('online', refreshNow);
  return () => {
    document.removeEventListener('visibilitychange', refreshIfStale);
    window.removeEventListener('online', refreshNow);
    if (account === uid) {
      account = null;
      set({ status: 'idle', plan: null });
    }
  };
}

/** Sign-out: nothing about the account's plan stays on the device. */
export function clearPlan(uid: string): void {
  try {
    localStorage.removeItem(cacheKey(uid));
    localStorage.removeItem(paidKey(uid));
  } catch {
    /* storage unavailable */
  }
}

/** The checkout finished: until the plan says Pro, don't offer to pay again (paymentPending). */
export function markPaid(uid: string): void {
  try {
    localStorage.setItem(paidKey(uid), String(Date.now()));
  } catch {
    /* storage unavailable */
  }
}

/** Paid on this device in the last day, and the plan doesn't say Pro yet. */
export function paymentPending(uid: string): boolean {
  try {
    const at = Number(localStorage.getItem(paidKey(uid)));
    return at > 0 && Date.now() - at < PAID_MS;
  } catch {
    return false;
  }
}

export interface PlanAccess {
  plan: PlanInfo | null;
  /** Still waiting for the first answer. */
  loading: boolean;
  /** Full access. True as well when the plan can't be read: never lock a paying member out. */
  pro: boolean;
  /** An upgrade can be offered here: sales are open, the person is on Free, and this isn't the Play app. */
  canBuy: boolean;
  /** Free receipts left this month; null = no limit. */
  receiptsLeft: number | null;
}

export function usePlan(): PlanAccess {
  const { status, plan } = useSyncExternalStore(subscribe, snapshot, snapshot);
  const pro = plan ? plan.pro : true;
  return {
    plan,
    loading: !plan && (status === 'idle' || status === 'loading'),
    pro,
    canBuy: !!plan?.checkout && !plan.pro && !isPlayBuild(),
    receiptsLeft: plan && !plan.pro ? Math.max(0, plan.receipts_limit - plan.receipts_used) : null,
  };
}

/** The member's page at Paddle (card, invoices, cancel); never offered in the Play app. */
export function portalUrl(plan: PlanInfo | null): string | null {
  if (isPlayBuild() || !plan?.checkout?.portal) return null;
  try {
    const u = new URL(plan.checkout.portal);
    return u.protocol === 'https:' && (u.hostname === 'paddle.com' || u.hostname.endsWith('.paddle.com')) ? u.toString() : null;
  } catch {
    return null;
  }
}

/** "22 December 2027" */
export const planDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
