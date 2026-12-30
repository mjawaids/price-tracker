/* Where the extension keeps lists and waiting changes, and how it talks to the
   server.

   Every change is written to the queue first and sent straight after, because
   a popup can be closed (and its requests cancelled) at any moment. The service
   worker sends whatever is left, once a minute, until the server has it. Each
   new item carries its own id, so sending it twice can't add it twice. */
import { enqueueChange } from './lists';
import type { Change, Item, List, Snapshot } from './lists';
import { refreshSession, storedUser, supabase } from './supabase';

export const QUEUE_KEY = 'sl_queue';
export const RETRY_ALARM = 'sl-send-queue';
const snapshotKey = (userId: string) => 'sl_snapshot_' + userId;
const pickedKey = (userId: string) => 'sl_list_' + userId;

export async function readQueue(): Promise<Change[]> {
  const value = (await chrome.storage.local.get(QUEUE_KEY))[QUEUE_KEY];
  return Array.isArray(value) ? (value as Change[]) : [];
}

/** Runs one at a time across the popup and the service worker. */
async function withQueueLock<T>(run: () => Promise<T>): Promise<T> {
  return await navigator.locks.request('sl-queue', run);
}

const setRetryAlarm = () => chrome.alarms.create(RETRY_ALARM, { periodInMinutes: 1 });

export async function enqueue(changes: Change[]): Promise<void> {
  if (!changes.length) return;
  await withQueueLock(async () => {
    const queue = changes.reduce(enqueueChange, await readQueue());
    await chrome.storage.local.set({ [QUEUE_KEY]: queue });
    // Set before the first attempt, so a popup closed halfway is still covered.
    await setRetryAlarm();
  });
}

export async function readSnapshot(userId: string): Promise<Snapshot | null> {
  const value = (await chrome.storage.local.get(snapshotKey(userId)))[snapshotKey(userId)];
  return value && typeof value === 'object' ? (value as Snapshot) : null;
}

export async function readPicked(userId: string): Promise<string | null> {
  const value = (await chrome.storage.local.get(pickedKey(userId)))[pickedKey(userId)];
  return typeof value === 'string' ? value : null;
}

export async function writePicked(userId: string, listId: string): Promise<void> {
  await chrome.storage.local.set({ [pickedKey(userId)]: listId });
}

/** Removes the account's copy of its lists from this browser. */
export async function forgetLists(userId: string): Promise<void> {
  await chrome.storage.local.remove([snapshotKey(userId), pickedKey(userId)]);
}

type Row = Record<string, unknown>;
const PAGE = 1000;

const toList = (r: Row): List => ({
  id: String(r.id),
  name: String(r.name),
  sortOrder: Number(r.sort_order) || 0,
  createdAt: String(r.created_at),
});

const toItem = (r: Row): Item => ({
  id: String(r.id),
  listId: String(r.list_id),
  name: String(r.name),
  quantity: r.quantity == null ? null : Number(r.quantity),
  unit: r.unit == null ? null : String(r.unit),
  category: r.category == null ? null : String(r.category),
  done: !!r.done,
  doneAt: r.done_at == null ? null : String(r.done_at),
  sortOrder: Number(r.sort_order) || 0,
  createdAt: String(r.created_at),
});

async function fetchItems(userId: string): Promise<Item[]> {
  const out: Item[] = [];
  for (;;) {
    const { data, error } = await supabase
      .from('list_items')
      .select('id,list_id,name,quantity,unit,category,done,done_at,sort_order,created_at')
      .eq('user_id', userId)
      .is('cleared_at', null)
      .is('deleted_at', null)
      .order('created_at')
      .order('id')
      .range(out.length, out.length + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as Row[];
    out.push(...rows.map(toItem));
    if (rows.length < PAGE) return out;
  }
}

/** Reads the account's lists and open items and keeps them for next time.
    Throws when the server can't be reached. */
export async function fetchSnapshot(userId: string): Promise<Snapshot> {
  const [lists, items] = await Promise.all([
    supabase
      .from('lists')
      .select('id,name,sort_order,created_at')
      .eq('user_id', userId)
      .is('deleted_at', null)
      .order('sort_order'),
    fetchItems(userId),
  ]);
  if (lists.error) throw lists.error;
  const snapshot: Snapshot = { lists: ((lists.data ?? []) as Row[]).map(toList), items, at: Date.now() };
  await chrome.storage.local.set({ [snapshotKey(userId)]: snapshot });
  return snapshot;
}

/** Errors that will never succeed on a retry: bad data, or a list deleted elsewhere. */
const isPermanent = (code?: string) => /^2[23]/.test(code || '');

/** True when the change is done with: sent, already there, or one the server
    will never take. */
async function send(change: Change): Promise<boolean> {
  const now = new Date().toISOString();
  let error: { code?: string; message: string } | null = null;
  if (change.op === 'list') {
    const l = change.list;
    ({ error } = await supabase.from('lists').insert({
      id: l.id, user_id: change.userId, name: l.name, sort_order: l.sortOrder,
      created_at: l.createdAt, updated_at: now, deleted_at: null,
    }));
  } else if (change.op === 'add') {
    const i = change.item;
    ({ error } = await supabase.from('list_items').insert({
      id: i.id, list_id: i.listId, user_id: change.userId, name: i.name, quantity: i.quantity,
      unit: i.unit, note: null, category: i.category, done: i.done, done_at: i.doneAt,
      cleared_at: null, sort_order: i.sortOrder, product_id: null, created_at: i.createdAt,
      updated_at: now, deleted_at: null,
    }));
  } else {
    const f = change.fields;
    const row: Row = {};
    if ('quantity' in f) row.quantity = f.quantity;
    if ('unit' in f) row.unit = f.unit;
    if ('done' in f) row.done = f.done;
    if ('doneAt' in f) row.done_at = f.doneAt;
    ({ error } = await supabase.from('list_items').update(row).eq('id', change.itemId));
  }
  if (!error || error.code === '23505') return true; // 23505: an earlier try arrived, only its answer was lost
  if (isPermanent(error.code)) {
    console.warn('The server refused a change, so it was dropped:', error.message);
    return true;
  }
  console.warn('Could not send a change yet:', error.message);
  return false;
}

const ORDER: Record<Change['op'], number> = { list: 0, add: 1, patch: 2 };

/** Sends the signed-in account's waiting changes, lists first. Changes of
    another account stay until that account signs in again. Resolves true when
    nothing of this account is left waiting. */
export async function sendQueue(): Promise<boolean> {
  return await navigator.locks.request('sl-send', async () => {
    const user = await storedUser();
    const mine = user ? (await readQueue()).filter((c) => c.userId === user.id) : [];
    if (mine.length && navigator.onLine && (await refreshSession())) {
      for (const change of [...mine].sort((a, b) => ORDER[a.op] - ORDER[b.op])) {
        // Re-read: the popup may have folded a new edit into this change meanwhile.
        const latest = (await readQueue()).find((c) => c.key === change.key);
        if (!latest) continue;
        if (!(await send(latest))) {
          if (latest.op === 'list') break; // its items can't go before it
          continue;
        }
        await withQueueLock(async () => {
          const queue = await readQueue();
          const now = queue.find((c) => c.key === latest.key);
          // Edited again while on its way: keep the newer version for the next round.
          if (!now) return;
          let next = queue.filter((c) => c.key !== latest.key);
          if (JSON.stringify(now) !== JSON.stringify(latest)) {
            // A sent item edited on its way would only meet "already there" next
            // time, so its edit goes on as a change of its own.
            const edited: Change =
              now.op === 'add' && latest.op === 'add'
                ? {
                    key: now.key + ':edit',
                    userId: now.userId,
                    op: 'patch',
                    itemId: now.item.id,
                    fields: { quantity: now.item.quantity, unit: now.item.unit, done: now.item.done, doneAt: now.item.doneAt },
                  }
                : now;
            next = enqueueChange(next, edited);
          }
          await chrome.storage.local.set({ [QUEUE_KEY]: next });
        });
      }
    }
    return await withQueueLock(async () => {
      const left = !!user && (await readQueue()).some((c) => c.userId === user.id);
      if (left) await setRetryAlarm();
      else await chrome.alarms.clear(RETRY_ALARM);
      return !left;
    });
  });
}
