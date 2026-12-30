// Records once per account that this person uses SpendLess (spendless.app_users). The
// sign-in accounts are shared with other apps, so the account alone doesn't say so. New
// accounts then join the SpendLess email list (docs/deployment.md, "New accounts and Brevo").
import { supabase } from './supabase';

const key = (uid: string) => `spendless-app-user:${uid}`;

/** Safe to call on every start: offline or on an error it's tried again next time. */
export async function recordAppUser(uid: string): Promise<void> {
  try {
    if (localStorage.getItem(key(uid)) || !navigator.onLine) return;
    const { error } = await supabase
      .from('app_users')
      .upsert({ user_id: uid }, { onConflict: 'user_id', ignoreDuplicates: true });
    if (error) console.error('Could not record the app user:', error.code);
    else localStorage.setItem(key(uid), '1');
  } catch {
    /* storage or network unavailable */
  }
}
