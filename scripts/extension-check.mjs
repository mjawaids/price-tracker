/* npm run extension:check: builds the browser extension against a fake Supabase
   on localhost, loads it into Chromium and uses it the way a person would.
   Saves screenshots to extension-shots/ and fails on a broken flow, a console
   error or a serious accessibility issue. No account, secret or real project is
   involved. The Google window is a stand-in that approves at once. */
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';

const PORT = 54398;
const OUT = 'extension-shots';
const DIST = mkdtempSync(join(tmpdir(), 'sl-ext-'));
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// ---- fake Supabase ---------------------------------------------------------
const USER = { id: '11111111-1111-4111-8111-111111111111', email: 'shopper@example.com' };
const NEW_USER = { id: '22222222-2222-4222-8222-222222222222', email: 'new@example.com' };
const GROCERIES = 'aaaaaaaa-0000-4000-8000-000000000001';
const PARTY = 'aaaaaaaa-0000-4000-8000-000000000002';
const t0 = '2026-12-01T10:00:00.000Z';
const item = (id, list_id, name, extra = {}) => ({
  id, list_id, user_id: USER.id, name, quantity: null, unit: null, note: null, category: null, done: false,
  done_at: null, cleared_at: null, sort_order: 1, product_id: null, created_at: t0, updated_at: t0, deleted_at: null, ...extra,
});
let db;
const resetDb = () => {
  db = {
    lists: [
      { id: GROCERIES, user_id: USER.id, name: 'Groceries', sort_order: 1, created_at: t0, updated_at: t0, deleted_at: null },
      { id: PARTY, user_id: USER.id, name: 'Party', sort_order: 2, created_at: t0, updated_at: t0, deleted_at: null },
    ],
    list_items: [
      item('bbbbbbbb-0000-4000-8000-000000000001', GROCERIES, 'Milk', { category: 'dairy', sort_order: 1 }),
      item('bbbbbbbb-0000-4000-8000-000000000002', GROCERIES, 'Bread', { category: 'bakery', sort_order: 2, done: true, done_at: t0 }),
      item('bbbbbbbb-0000-4000-8000-000000000003', GROCERIES, 'Basmati rice', { category: 'grains', sort_order: 3, quantity: 5, unit: 'kg' }),
      item('bbbbbbbb-0000-4000-8000-000000000004', GROCERIES, 'Old cleared', { cleared_at: t0 }),
    ],
  };
};
resetDb();
let current = USER;
let down = false;
let authorizeRequest = null;
let refreshes = 0;
const wrongSchema = [];
const session = (expiresIn = 3600) => ({
  access_token: 'token',
  refresh_token: 'refresh',
  token_type: 'bearer',
  expires_in: expiresIn,
  expires_at: Math.floor(Date.now() / 1000) + expiresIn,
  user: { ...current, aud: 'authenticated', role: 'authenticated', app_metadata: {}, identities: [] },
});

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (status, body) => {
    res.writeHead(status, { ...cors, 'content-type': 'application/json' });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };
  if (req.method === 'OPTIONS') return json(200, {});
  if (down) return req.socket.destroy();
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : null;

  if (url.pathname === '/auth/v1/authorize') {
    authorizeRequest = Object.fromEntries(url.searchParams);
    res.writeHead(302, { location: `${url.searchParams.get('redirect_to')}?code=test-code` });
    return res.end();
  }
  if (url.pathname === '/auth/v1/token') {
    const grant = url.searchParams.get('grant_type');
    if (grant === 'refresh_token') refreshes++;
    if (grant === 'pkce' && !(body.auth_code === 'test-code' && body.code_verifier)) return json(400, { msg: 'bad code' });
    if (grant === 'password') {
      if (body.password !== 'correct horse') return json(400, { code: 'invalid_credentials', msg: 'Invalid login credentials' });
      current = body.email === NEW_USER.email ? NEW_USER : USER;
    }
    return json(200, session());
  }
  if (url.pathname === '/auth/v1/logout') return json(204);

  const table = url.pathname.replace('/rest/v1/', '');
  const rows = db[table];
  if (!rows) return json(501, { message: `no fixture for ${req.method} ${url.pathname}` });
  const profile = req.headers[req.method === 'GET' ? 'accept-profile' : 'content-profile'];
  if (profile !== 'spendless') wrongSchema.push(`${req.method} ${table}: ${profile}`);
  const match = (r) => {
    for (const [key, value] of url.searchParams) {
      if (['select', 'order', 'offset', 'limit'].includes(key)) continue;
      if (value === 'is.null' && r[key] != null) return false;
      const eq = /^eq\.(.*)$/.exec(value);
      if (eq && String(r[key]) !== eq[1]) return false;
    }
    return true;
  };
  if (req.method === 'POST') {
    const row = Array.isArray(body) ? body[0] : body;
    if (rows.some((r) => r.id === row.id)) return json(409, { code: '23505', message: 'duplicate key' });
    if (table === 'list_items' && !db.lists.some((l) => l.id === row.list_id)) return json(409, { code: '23503', message: 'no list' });
    rows.push({ ...row, updated_at: new Date().toISOString() });
    return json(201);
  }
  if (req.method === 'PATCH') {
    for (const r of rows.filter(match)) Object.assign(r, body, { updated_at: new Date().toISOString() });
    return json(204);
  }
  let out = rows.filter(match);
  const order = url.searchParams.get('order') || '';
  if (order.startsWith('sort_order')) out = [...out].sort((a, b) => a.sort_order - b.sort_order);
  if (order.startsWith('created_at')) out = [...out].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const offset = Number(url.searchParams.get('offset') ?? 0);
  return json(200, out.slice(offset, offset + Number(url.searchParams.get('limit') ?? 1000)));
});
await new Promise((done) => server.listen(PORT, '127.0.0.1', done));

// ---- build and load ----------------------------------------------------------
execFileSync('npx', ['vite', 'build', '-c', 'extension/vite.config.ts', '--outDir', DIST, '--logLevel', 'warn'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_SUPABASE_URL: `http://127.0.0.1:${PORT}`, VITE_SUPABASE_ANON_KEY: 'extension-check' },
});

const profile = mkdtempSync(join(tmpdir(), 'sl-profile-'));
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  headless: true,
  viewport: { width: 380, height: 600 },
  deviceScaleFactor: 2,
  args: [
    `--disable-extensions-except=${resolve(DIST)}`,
    `--load-extension=${resolve(DIST)}`,
    // Reaching a server on this computer would otherwise need a prompt.
    '--disable-features=LocalNetworkAccessChecks',
  ],
});
const problems = [];
const passed = [];
let expectErrors = false;

async function openPopup() {
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !expectErrors && problems.push(`console: ${m.text()}`));
  await page.goto(popupUrl);
  return page;
}
async function shot(page, name) {
  await page.locator('main').screenshot({ path: `${OUT}/${name}.png` });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  if (wide > 380) problems.push(`${name}: ${wide}px wide, scrolls sideways`);
  // Browsers stop popups at 600px, so a longer list has to scroll to its end.
  const left = await page.evaluate(() => {
    const view = document.scrollingElement;
    view.scrollTop = view.scrollHeight;
    const hidden = document.querySelector('main').getBoundingClientRect().bottom - innerHeight;
    view.scrollTop = 0;
    return hidden;
  });
  if (left > 1) problems.push(`${name}: the last ${Math.round(left)}px can't be scrolled to`);
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  for (const v of violations)
    if (['serious', 'critical'].includes(v.impact)) problems.push(`${name}: axe ${v.id} at ${v.nodes[0].target.join(' ')}`);
}
/** The add row: a box as wide as it can be, Add beside it, and nothing in the box cut off. */
async function addRow(page, name) {
  const r = await page.evaluate(() => {
    const area = document.querySelector('.sl-add textarea');
    const [form, text, add] = [area.form, area, area.form.querySelector('button')].map((e) => e.getBoundingClientRect());
    return {
      beside: add.left >= text.right && Math.abs(add.bottom - text.bottom) < 1,
      fills: Math.abs(text.left - form.left) < 1 && Math.abs(add.right - form.right) < 1 && add.left - text.right < 12,
      fits: area.scrollHeight <= area.clientHeight,
      height: text.height,
    };
  });
  if (!r.beside) problems.push(`${name}: the Add button isn't beside the box`);
  if (!r.fills) problems.push(`${name}: the add row leaves a gap`);
  if (!r.fits) problems.push(`${name}: the text in the add box is cut off`);
  return r.height;
}
async function step(name, run) {
  await run();
  passed.push(name);
}
const signedIn = (page) => page.getByRole('button', { name: 'Sign out' }).waitFor({ timeout: 10000 });
const box = (page) => page.getByLabel(/^Add to /);
const until = async (check, what) => {
  for (let i = 0; i < 60; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.fail(`timed out waiting for ${what}`);
};
const rowsNamed = (name) => db.list_items.filter((r) => r.name === name);

let popupUrl;
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  popupUrl = new URL('/popup.html', worker.url()).href;
  worker.on('console', (m) => m.type() === 'error' && !expectErrors && problems.push(`worker: ${m.text()}`));

  await step('signed out, and a wrong password is explained', async () => {
    const page = await openPopup();
    await page.getByRole('button', { name: 'Sign in' }).waitFor();
    await shot(page, '1-signin');
    await page.getByLabel('Email').fill(USER.email);
    await page.getByLabel('Password').fill('wrong');
    expectErrors = true; // the browser logs the 400 itself
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('alert').getByText('Invalid login credentials').waitFor();
    expectErrors = false;
    await page.close();
  });

  await step('email sign-in shows what is left to buy, by aisle, without cleared items', async () => {
    const page = await openPopup();
    await page.getByLabel('Email').fill(USER.email);
    await page.getByLabel('Password').fill('correct horse');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await signedIn(page);
    await page.getByRole('listitem').filter({ hasText: 'Milk' }).waitFor();
    await page.getByText('Basmati rice').waitFor();
    await page.getByText('5 kg').waitFor();
    await page.getByRole('heading', { name: 'Dairy & Eggs' }).waitFor();
    assert.equal(await page.getByText('Old cleared').count(), 0);
    assert.equal(await page.getByText('Bread').count(), 0, 'ticked items stay folded away');
    await page.getByRole('button', { name: /In your cart/ }).click();
    await page.getByText('Bread').waitFor();
    await shot(page, '2-list');
    assert.ok((await addRow(page, 'empty box')) < 44, 'the empty box is one line');
    await page.close();
  });

  await step('quick add: a new item goes to the right aisle, a repeat raises the quantity', async () => {
    const page = await openPopup();
    await signedIn(page);
    await page.getByText('Basmati rice').waitFor();
    await box(page).fill('2 eggs');
    await box(page).press('Enter');
    await page.getByText('Added Eggs.').waitFor();
    await until(() => rowsNamed('Eggs').length === 1, 'the new item on the server');
    const eggs = rowsNamed('Eggs')[0];
    assert.equal(eggs.quantity, 2);
    assert.equal(eggs.category, 'dairy');
    assert.equal(eggs.list_id, GROCERIES);
    assert.equal(eggs.user_id, USER.id);
    await box(page).fill('milk');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByText('Milk was already on your list, now ×2.').waitFor();
    await until(() => rowsNamed('Milk')[0].quantity === 2, 'the quantity on the server');
    assert.equal(rowsNamed('Milk').length, 1);
    await box(page).fill('bread');
    await box(page).press('Enter');
    await page.getByText('Bread is back on your list.').waitFor();
    await until(() => rowsNamed('Bread')[0].done === false, 'bread back on the list');
    await shot(page, '3-added');
    await page.close();
  });

  await step('ticking off an item, and putting it back', async () => {
    const page = await openPopup();
    await signedIn(page);
    await page.getByRole('checkbox', { name: /Basmati rice/ }).click();
    await page.getByText('Ticked off Basmati rice.').waitFor();
    await until(() => rowsNamed('Basmati rice')[0].done === true, 'the tick on the server');
    assert.ok(rowsNamed('Basmati rice')[0].done_at, 'no time ticked');
    await page.getByRole('button', { name: /In your cart/ }).click();
    await page.getByRole('checkbox', { name: /Basmati rice/ }).click();
    await until(() => rowsNamed('Basmati rice')[0].done === false, 'the untick on the server');
    assert.equal(rowsNamed('Basmati rice')[0].done_at, null);
    await page.close();
  });

  await step('a draft survives closing the popup', async () => {
    let page = await openPopup();
    await signedIn(page);
    await box(page).fill('Half a th');
    await page.waitForTimeout(200);
    await page.close();
    page = await openPopup();
    await page.waitForFunction(() => document.querySelector('textarea')?.value === 'Half a th');
    await box(page).fill('');
    await page.waitForTimeout(200);
    await page.close();
  });

  await step('right-click: a selected ingredient list becomes one item per line', async () => {
    const page = await openPopup();
    await signedIn(page);
    // The menu itself is drawn by the browser, so hand the worker its click.
    await worker.evaluate(() =>
      chrome.contextMenus.onClicked.dispatch({ menuItemId: 'sl-add-selection', selectionText: '\n- 1 kg sugar\n• Tomatoes \n2. Fresh   mint\n' })
    );
    await page.waitForTimeout(500);
    await page.close();
    const again = await openPopup();
    await again.waitForFunction(() => document.querySelector('textarea')?.value === '1 kg sugar\nTomatoes\nFresh mint');
    await again.getByText('Each line becomes one item.').waitFor();
    await shot(again, '4-right-click');
    await addRow(again, 'three lines');
    await again.getByRole('button', { name: 'Add 3' }).click();
    await again.getByText('Added 3 items.').waitFor();
    await until(() => ['Sugar', 'Tomatoes', 'Fresh mint'].every((n) => rowsNamed(n).length === 1), 'three new items');
    assert.equal(rowsNamed('Sugar')[0].unit, 'kg');
    assert.equal(rowsNamed('Tomatoes')[0].category, 'fruits-veg');
    await again.close();
  });

  await step('another list can be picked, and stays picked', async () => {
    let page = await openPopup();
    await signedIn(page);
    await page.getByLabel('List').selectOption({ label: 'Party' });
    await box(page).fill('Balloons');
    await box(page).press('Enter');
    await until(() => rowsNamed('Balloons').length === 1, 'the party item');
    assert.equal(rowsNamed('Balloons')[0].list_id, PARTY);
    await page.close();
    page = await openPopup();
    await page.getByRole('listitem').filter({ hasText: 'Balloons' }).waitFor();
    assert.equal(await page.getByLabel('List').inputValue(), PARTY);
    await page.getByLabel('List').selectOption({ label: 'Groceries' });
    await page.close();
  });

  await step('the add row holds a long list name and a long item', async () => {
    const party = db.lists.find((l) => l.id === PARTY);
    party.name = 'Monthly shop for the whole family';
    const page = await openPopup();
    await signedIn(page);
    await page.getByLabel('List').selectOption({ label: party.name });
    assert.ok((await addRow(page, 'long list name')) < 44, 'a long list name keeps the box to one line');
    await shot(page, '8-long-list-name');
    await box(page).fill('Canbebe diapers 5 size jumbo pack of 64, the blue one');
    await addRow(page, 'long item');
    await shot(page, '9-long-item');
    await box(page).fill('');
    await page.getByLabel('List').selectOption({ label: 'Groceries' });
    await page.waitForTimeout(200);
    await page.close();
    party.name = 'Party';
  });

  await step('server unreachable: changes are kept, then the service worker sends them once', async () => {
    const page = await openPopup();
    await signedIn(page);
    await page.getByText('Basmati rice').waitFor();
    expectErrors = true;
    down = true;
    await box(page).fill('Green tea');
    await box(page).press('Enter');
    await page.getByText(/Saved on this device/).waitFor({ timeout: 20000 });
    await page.getByRole('checkbox', { name: /Green tea/ }).click();
    await page.getByText('2 changes waiting to sync').waitFor({ timeout: 20000 }).catch(async () => {
      // The tick folds into the waiting item, so one change is also right.
      await page.getByText('1 change waiting to sync').waitFor();
    });
    await shot(page, '5-offline');
    assert.equal(rowsNamed('Green tea').length, 0);
    assert.ok(await worker.evaluate(() => chrome.alarms.get('sl-send-queue')), 'no retry alarm');
    down = false;
    // What the alarm does a minute later.
    await worker.evaluate(() => chrome.alarms.create('sl-send-queue', { when: Date.now() + 100 }));
    await until(() => rowsNamed('Green tea').length === 1, 'the waiting item');
    await until(() => rowsNamed('Green tea')[0].done === true, 'the waiting tick');
    await new Promise((r) => setTimeout(r, 1000));
    expectErrors = false;
    assert.equal(rowsNamed('Green tea').length, 1);
    await page.getByText(/waiting to sync/).waitFor({ state: 'detached' });
    await page.close();
    assert.equal(await worker.evaluate(() => chrome.alarms.get('sl-send-queue')), undefined);
  });

  await step('opened offline: the last copy is shown, and adding still works', async () => {
    expectErrors = true;
    await context.setOffline(true);
    const page = await openPopup();
    await page.getByText('Basmati rice').waitFor();
    await page.getByText('Offline: showing your last copy').waitFor({ timeout: 10000 });
    await box(page).fill('Yogurt');
    await box(page).press('Enter');
    await page.getByText(/Saved on this device/).waitFor({ timeout: 10000 });
    await context.setOffline(false);
    await until(() => rowsNamed('Yogurt').length === 1, 'the item added offline');
    await page.close();
    expectErrors = false;
  });

  await step('an expired session is renewed', async () => {
    await worker.evaluate(async () => {
      const { sl_session } = await chrome.storage.local.get('sl_session');
      const s = JSON.parse(sl_session);
      s.expires_at = Math.floor(Date.now() / 1000) - 60;
      await chrome.storage.local.set({ sl_session: JSON.stringify(s) });
    });
    const before = refreshes;
    const page = await openPopup();
    await signedIn(page);
    await page.waitForTimeout(1000);
    assert.equal(refreshes, before + 1);
    await page.close();
  });

  await step('signing out with a change waiting warns first, and removes the lists from the browser', async () => {
    const page = await openPopup();
    await signedIn(page);
    await page.getByText('Basmati rice').waitFor();
    expectErrors = true;
    down = true;
    await box(page).fill('Added just before leaving');
    await box(page).press('Enter');
    await page.getByText(/Saved on this device/).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByText("1 change hasn't synced yet.").waitFor();
    await shot(page, '6-sign-out-warning');
    await page.getByRole('button', { name: 'Sign out anyway' }).click();
    await page.getByRole('button', { name: 'Continue with Google' }).waitFor({ timeout: 2000 });
    const left = await worker.evaluate(() => chrome.storage.local.get(null));
    assert.equal(left.sl_session, undefined);
    assert.equal(Object.keys(left).filter((k) => k.startsWith('sl_snapshot_')).length, 0, 'lists left behind');
    down = false;
    await page.close();
    expectErrors = false;
  });

  await step('Google sign-in through the service worker sends what waited', async () => {
    const page = await openPopup();
    await page.getByRole('button', { name: 'Continue with Google' }).click();
    await signedIn(page);
    assert.equal(authorizeRequest.provider, 'google');
    assert.match(authorizeRequest.redirect_to, /^https:\/\/[a-p]{32}\.chromiumapp\.org\/$/);
    assert.ok(authorizeRequest.code_challenge, 'sign-in without PKCE');
    await until(() => rowsNamed('Added just before leaving').length === 1, 'the item kept from before');
    await page.getByRole('listitem').filter({ hasText: 'Added just before leaving' }).waitFor();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.close();
  });

  await step('a new account with no list gets a Groceries list it can add to', async () => {
    const page = await openPopup();
    await page.getByLabel('Email').fill(NEW_USER.email);
    await page.getByLabel('Password').fill('correct horse');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await signedIn(page);
    await until(() => db.lists.some((l) => l.user_id === NEW_USER.id), 'the first list');
    assert.equal(db.lists.filter((l) => l.user_id === NEW_USER.id).length, 1);
    assert.equal(db.lists.find((l) => l.user_id === NEW_USER.id).name, 'Groceries');
    await page.getByText('Nothing left to buy on this list.').waitFor();
    await shot(page, '7-new-account');
    await page.close();
  });

  assert.deepEqual(wrongSchema, [], 'requests outside the spendless schema');
} catch (err) {
  problems.push(`after "${passed.at(-1) ?? 'start'}": ${err.stack}`);
} finally {
  await context.close();
  server.close();
  rmSync(profile, { recursive: true, force: true });
  rmSync(DIST, { recursive: true, force: true });
}

for (const name of passed) console.log(`ok  ${name}`);
for (const p of problems) console.log(`FAIL  ${p}`);
console.log(problems.length ? `${problems.length} problem(s).` : `All good. Screenshots are in ${OUT}/.`);
process.exit(problems.length ? 1 : 0);
