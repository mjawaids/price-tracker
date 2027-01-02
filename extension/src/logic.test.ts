/* The extension's rules without a browser: npm run extension:test. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addLines, enqueueChange, firstList, pickList, tick, view } from './lists';
import type { Change, Item, Snapshot } from './lists';
import { addSelection, draftLines } from './draft';

const U = 'user-1';
let n = 0;
const ids = { newId: () => `id-${++n}`, now: () => new Date('2026-12-30T12:00:00Z') };
const item = (id: string, name: string, extra: Partial<Item> = {}): Item => ({
  id, listId: 'L1', name, quantity: null, unit: null, category: null, done: false, doneAt: null,
  sortOrder: 1, createdAt: '2026-12-01T00:00:00Z', ...extra,
});
const snap = (items: Item[]): Snapshot => ({
  lists: [{ id: 'L1', name: 'Groceries', sortOrder: 1, createdAt: '2026-12-01T00:00:00Z' }],
  items,
  at: 1,
});

test('a new item is parsed like the app and filed in its aisle', () => {
  const r = addLines(snap([]), 'L1', ['2 eggs', '1kg sugar', 'tomatoes'], U, ids);
  assert.deepEqual(r.added.map((i) => [i.name, i.quantity, i.unit]), [['Eggs', 2, null], ['Sugar', 1, 'kg'], ['Tomatoes', null, null]]);
  assert.equal(r.added[0].category, 'dairy');
  assert.equal(r.added[2].category, 'fruits-veg');
  assert.equal(r.changes.length, 3);
  assert.ok(r.changes.every((c) => c.op === 'add'));
});

test('an item already on the list gets more, a ticked one comes back', () => {
  const s = snap([item('m', 'Milk', { quantity: 2 }), item('b', 'Bread', { done: true, doneAt: 'x', quantity: 3 })]);
  const r = addLines(s, 'L1', ['milk', 'bread'], U, ids);
  assert.equal(r.added.length, 0);
  const milk = r.merged.find((m) => m.id === 'm')!;
  const bread = r.merged.find((m) => m.id === 'b')!;
  assert.equal(milk.quantity, 3);
  assert.equal(bread.done, false);
  assert.equal(bread.doneAt, null);
  assert.equal(bread.quantity, null);
});

test('the same new item twice in one go is added once', () => {
  const r = addLines(snap([]), 'L1', ['milk', '2 milk'], U, ids);
  assert.equal(r.added.length, 1);
  assert.equal(r.added[0].quantity, 3);
  assert.equal(r.changes.length, 1);
  assert.equal((r.changes[0] as Extract<Change, { op: 'add' }>).item.quantity, 3);
});

test('an aisle the person chose before is kept for the same name', () => {
  const s = snap([item('x', 'Paneer', { category: 'frozen', done: true })]);
  const other = { ...s, lists: [...s.lists, { id: 'L2', name: 'Party', sortOrder: 2, createdAt: 'z' }] };
  const r = addLines(other, 'L2', ['paneer'], U, ids);
  assert.equal(r.added[0].category, 'frozen');
});

test('waiting changes are laid over the last copy, for their own account only', () => {
  const s = snap([item('m', 'Milk')]);
  const q: Change[] = [
    tick(item('m', 'Milk'), true, U, ids),
    { key: 'a', userId: U, op: 'add', item: item('t', 'Tea') },
    { key: 'b', userId: 'someone-else', op: 'add', item: item('z', 'Not mine') },
  ];
  const v = view(s, q, U);
  assert.deepEqual(v.items.map((i) => [i.name, i.done]), [['Milk', true], ['Tea', false]]);
});

test('a tick on an item that is still waiting goes into that item', () => {
  let q: Change[] = [{ key: 't', userId: U, op: 'add', item: item('t', 'Tea') }];
  q = enqueueChange(q, tick(item('t', 'Tea'), true, U, ids));
  assert.equal(q.length, 1);
  assert.equal((q[0] as Extract<Change, { op: 'add' }>).item.done, true);
  q = enqueueChange(q, { key: 'p1', userId: U, op: 'patch', itemId: 'm', fields: { quantity: 2 } });
  q = enqueueChange(q, { key: 'p2', userId: U, op: 'patch', itemId: 'm', fields: { done: true } });
  assert.equal(q.length, 2);
  assert.deepEqual((q[1] as Extract<Change, { op: 'patch' }>).fields, { quantity: 2, done: true });
});

test('the picked list, and a first list for a new account', () => {
  const lists = [
    { id: 'a', name: 'A', sortOrder: 1, createdAt: '' },
    { id: 'b', name: 'B', sortOrder: 2, createdAt: '' },
  ];
  assert.equal(pickList(lists, 'b')?.id, 'b');
  assert.equal(pickList(lists, 'gone')?.id, 'a');
  assert.equal(pickList([], null), null);
  const f = firstList(U, ids);
  assert.equal(f.op === 'list' && f.list.name, 'Groceries');
});

test('selected text: one item per line, bullets and numbers taken off', () => {
  assert.deepEqual(draftLines('- 1 kg sugar\n• Tomatoes\n2. Fresh   mint\n\n'), ['1 kg sugar', 'Tomatoes', 'Fresh mint']);
  assert.equal(addSelection('milk', '  eggs \n bread'), 'milk\neggs\nbread');
  assert.equal(addSelection('milk', '   '), 'milk');
  assert.equal(addSelection('', 'x'.repeat(300)).length, 120);
  assert.equal(draftLines(addSelection('', Array.from({ length: 80 }, (_, i) => `item ${i}`).join('\n'))).length, 50);
});
