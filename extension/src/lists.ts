/* The lists as the extension sees them: the last copy read from the server,
   with this browser's changes that haven't reached it yet laid on top. Nothing
   here touches the browser or the network, so the rules can be checked alone.

   Adding follows the app's quick add (src/contexts/ListsContext.tsx addItems):
   the same parser, and an item already on the list gets its quantity raised, or
   comes back if it was ticked off, instead of being added twice. */
import { parseQuickAdd } from '../../src/utils/quickAdd';
import { dictionaryCategory, normalizeName } from '../../src/lib/groceryDictionary';

export const DEFAULT_LIST_NAME = 'Groceries';

export interface List {
  id: string;
  name: string;
  sortOrder: number;
  createdAt: string;
}

export interface Item {
  id: string;
  listId: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  category: string | null;
  done: boolean;
  doneAt: string | null;
  sortOrder: number;
  createdAt: string;
}

export interface Snapshot {
  lists: List[];
  /** Items not yet cleared or deleted, on every list. */
  items: Item[];
  /** When the server was last read, ms. */
  at: number;
}

export type ItemFields = Partial<Pick<Item, 'quantity' | 'unit' | 'done' | 'doneAt'>>;

/** A change waiting to reach the server. `key` is unique per change. */
export type Change =
  | { key: string; userId: string; op: 'list'; list: List }
  | { key: string; userId: string; op: 'add'; item: Item }
  | { key: string; userId: string; op: 'patch'; itemId: string; fields: ItemFields };

const byOrder = <T extends { sortOrder: number; createdAt: string }>(a: T, b: T) =>
  a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt);

/** The snapshot with the waiting changes of one account applied. */
export function view(snapshot: Snapshot | null, changes: Change[], userId: string): Snapshot {
  const mine = changes.filter((c) => c.userId === userId);
  const lists = new Map((snapshot?.lists ?? []).map((l) => [l.id, l]));
  const items = new Map((snapshot?.items ?? []).map((i) => [i.id, i]));
  for (const c of mine) {
    if (c.op === 'list' && !lists.has(c.list.id)) lists.set(c.list.id, c.list);
    if (c.op === 'add' && !items.has(c.item.id)) items.set(c.item.id, c.item);
  }
  for (const c of mine) {
    if (c.op !== 'patch') continue;
    const item = items.get(c.itemId);
    if (item) items.set(item.id, { ...item, ...c.fields });
  }
  return {
    lists: [...lists.values()].sort(byOrder),
    items: [...items.values()].filter((i) => lists.has(i.listId)).sort(byOrder),
    at: snapshot?.at ?? 0,
  };
}

/** Folds a new change into the queue: edits to an item that is still waiting to
    be added go into that item, and two edits to one item become one. */
export function enqueueChange(queue: Change[], change: Change): Change[] {
  if (change.op !== 'patch') return [...queue, change];
  const out = [...queue];
  const add = out.findIndex((c) => c.op === 'add' && c.item.id === change.itemId);
  if (add >= 0) {
    const c = out[add] as Extract<Change, { op: 'add' }>;
    out[add] = { ...c, item: { ...c.item, ...change.fields } };
    return out;
  }
  const patch = out.findIndex((c) => c.op === 'patch' && c.itemId === change.itemId);
  if (patch >= 0) {
    const c = out[patch] as Extract<Change, { op: 'patch' }>;
    out[patch] = { ...c, fields: { ...c.fields, ...change.fields } };
    return out;
  }
  return [...out, change];
}

export interface AddResult {
  changes: Change[];
  added: Item[];
  merged: Item[];
}

export interface Ids {
  newId: () => string;
  now: () => Date;
}

const defaultIds: Ids = { newId: () => crypto.randomUUID(), now: () => new Date() };

/** The changes that add these lines to a list, one item per line. */
export function addLines(current: Snapshot, listId: string, lines: string[], userId: string, ids: Ids = defaultIds): AddResult {
  const result: AddResult = { changes: [], added: [], merged: [] };
  // What each name was filed under before, so "milk" stays in the aisle the person moved it to.
  const history = new Map(current.items.filter((i) => i.category).map((i) => [normalizeName(i.name), i.category]));
  const onList = new Map(current.items.filter((i) => i.listId === listId).map((i) => [normalizeName(i.name), i]));
  let order = ids.now().getTime();
  for (const line of lines) {
    const p = parseQuickAdd(line);
    if (!p) continue;
    const key = normalizeName(p.name);
    const existing = onList.get(key);
    if (existing) {
      const fields: ItemFields = existing.done
        ? { done: false, doneAt: null, quantity: p.quantity, unit: p.unit ?? existing.unit }
        : { quantity: (existing.quantity ?? 1) + (p.quantity ?? 1), unit: p.unit ?? existing.unit };
      const merged = { ...existing, ...fields };
      onList.set(key, merged);
      result.changes.push({ key: ids.newId(), userId, op: 'patch', itemId: existing.id, fields });
      result.merged = [...result.merged.filter((m) => m.id !== merged.id), merged];
      continue;
    }
    const item: Item = {
      id: ids.newId(),
      listId,
      name: p.name,
      quantity: p.quantity,
      unit: p.unit,
      category: history.get(key) || dictionaryCategory(p.name) || 'other',
      done: false,
      doneAt: null,
      sortOrder: order++,
      createdAt: ids.now().toISOString(),
    };
    onList.set(key, item);
    result.changes.push({ key: item.id, userId, op: 'add', item });
    result.added.push(item);
  }
  // Two lines for one new item ("milk", "2 milk") end up as one waiting item.
  result.changes = result.changes.reduce<Change[]>((q, c) => enqueueChange(q, c), []);
  result.added = result.added.map((a) => onList.get(normalizeName(a.name)) ?? a);
  result.merged = result.merged.filter((m) => !result.added.some((a) => a.id === m.id));
  return result;
}

/** Ticks an item off, or puts it back. */
export function tick(item: Item, done: boolean, userId: string, ids: Ids = defaultIds): Change {
  return {
    key: ids.newId(),
    userId,
    op: 'patch',
    itemId: item.id,
    fields: { done, doneAt: done ? ids.now().toISOString() : null },
  };
}

/** A first list for an account that has none yet. */
export function firstList(userId: string, ids: Ids = defaultIds): Change {
  const list: List = { id: ids.newId(), name: DEFAULT_LIST_NAME, sortOrder: 1, createdAt: ids.now().toISOString() };
  return { key: list.id, userId, op: 'list', list };
}

/** The list to add to: the one picked last time if it still exists, else the first. */
export function pickList(lists: List[], lastPicked: string | null): List | null {
  return lists.find((l) => l.id === lastPicked) ?? lists[0] ?? null;
}
