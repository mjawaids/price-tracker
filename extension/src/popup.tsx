/* The toolbar popup: sign in, then add to a list, see what's left to buy and
   tick items off. */
/* eslint-disable react-refresh/only-export-components -- an entry file, never hot-reloaded */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './popup.css';
import { CATEGORIES, categoryId } from '../../src/lib/categories';
import { formatQty } from '../../src/utils/quickAdd';
import { draftLines, readDraft, writeDraft, MAX_LINES } from './draft';
import { AUTH_ERROR_KEY, GOOGLE_MESSAGE } from './google';
import { OPEN_APP_URL, PRIVACY_URL, SIGN_UP_URL } from './links';
import { addLines, firstList, pickList, tick, view } from './lists';
import type { Change, Item, Snapshot } from './lists';
import { QUEUE_KEY, enqueue, fetchSnapshot, forgetLists, readPicked, readQueue, readSnapshot, sendQueue, writePicked } from './store';
import { SESSION_KEY, forgetSession, storedUser, supabase } from './supabase';

interface Note {
  text: string;
  error?: boolean;
}

/** How long adding waits for the server before saying the items are kept here. */
const SEND_WAIT_MS = 4000;
const KEPT = 'Saved on this device. It will sync when you are back online.';

function NoteLine({ note }: { note: Note | null }) {
  return (
    <div className={'sl-note' + (note?.error ? ' error' : '')} role={note?.error ? 'alert' : 'status'}>
      {note?.text}
    </div>
  );
}

function Logo() {
  return (
    <div className="sl-logo">
      <img src="icons/icon-32.png" alt="" width={26} height={26} />
      <span>SpendLess</span>
    </div>
  );
}

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** The reason Google sign-in failed, once. */
async function takeAuthError(): Promise<string> {
  const stored = (await chrome.storage.session.get(AUTH_ERROR_KEY))[AUTH_ERROR_KEY];
  await chrome.storage.session.remove(AUTH_ERROR_KEY);
  return typeof stored === 'string' ? stored : '';
}

function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // Google sign-in runs while this popup is closed; its error waits here.
    void (async () => setError(await takeAuthError()))();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (err) setError(navigator.onLine ? err.message : "You're offline. Connect to the internet to sign in.");
    else onSignedIn();
  };

  const google = async () => {
    setError('');
    setBusy(true);
    try {
      await chrome.runtime.sendMessage(GOOGLE_MESSAGE);
      setError(await takeAuthError());
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="sl-signin">
      <div className="sl-head">
        <Logo />
      </div>
      <div className="sl-intro">
        <h1>Add to your list from any page</h1>
        <p>Sign in with your SpendLess account to add items, tick them off and see what's left to buy.</p>
      </div>
      <button type="button" className="sl-oauth" onClick={google} disabled={busy}>
        <GoogleG />
        Continue with Google
      </button>
      <div className="sl-divider">or</div>
      <form onSubmit={submit}>
        <label className="sl-field">
          <span>Email</span>
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="sl-field">
          <span>Password</span>
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button type="submit" className="sl-btn block" disabled={busy}>
          {busy ? 'Please wait…' : 'Sign in'}
        </button>
        <NoteLine note={error ? { text: error, error: true } : null} />
      </form>
      <p className="sl-small">
        New to SpendLess?{' '}
        <a href={SIGN_UP_URL} target="_blank" rel="noopener">
          Create a free account
        </a>
        <br />
        <a href={PRIVACY_URL} target="_blank" rel="noopener">
          Privacy Policy
        </a>
      </p>
    </main>
  );
}

const AISLE_ORDER = new Map(CATEGORIES.map((c, i) => [c.id, i]));
const AISLE_NAME = new Map(CATEGORIES.map((c) => [c.id, c.name]));

/** Still-to-buy items in aisle groups, in the order the app uses. */
function byAisle(items: Item[]): { id: string; name: string; items: Item[] }[] {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const id = categoryId(item.category) ?? 'other';
    groups.set(id, [...(groups.get(id) ?? []), item]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (AISLE_ORDER.get(a) ?? 99) - (AISLE_ORDER.get(b) ?? 99))
    .map(([id, list]) => ({ id, name: AISLE_NAME.get(id) ?? 'Other', items: list }));
}

function ItemRow({ item, onTick }: { item: Item; onTick: (item: Item, done: boolean) => void }) {
  const qty = formatQty(item.quantity, item.unit);
  return (
    <li className={'sl-item' + (item.done ? ' done' : '')}>
      <label>
        <input type="checkbox" checked={item.done} onChange={(e) => onTick(item, e.target.checked)} />
        <span className="name">{item.name}</span>
        {qty && <span className="qty">{qty}</span>}
      </label>
    </li>
  );
}

function Lists({ userId, onSignOut }: { userId: string; onSignOut: () => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [queue, setQueue] = useState<Change[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [text, setText] = useState('');
  const [note, setNote] = useState<Note | null>(null);
  const [showCart, setShowCart] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);

  const current = useMemo(() => view(snapshot, queue, userId), [snapshot, queue, userId]);
  const list = pickList(current.lists, picked);
  const onList = current.items.filter((i) => i.listId === list?.id);
  const toBuy = onList.filter((i) => !i.done);
  const inCart = onList.filter((i) => i.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
  const waiting = queue.filter((c) => c.userId === userId).length;

  const refreshQueue = useCallback(async () => setQueue(await readQueue()), []);

  const latestLoad = useRef(0);
  const reload = useCallback(async () => {
    const load = ++latestLoad.current;
    try {
      const next = await fetchSnapshot(userId);
      if (load !== latestLoad.current) return;
      setSnapshot(next);
      setLoadFailed(false);
      // A new account has no list yet: make the one the app would make.
      const q = await readQueue();
      if (!next.lists.length && !q.some((c) => c.userId === userId && c.op === 'list')) {
        await enqueue([firstList(userId)]);
        await refreshQueue();
        void sendQueue().then(reload);
      }
    } catch {
      if (load === latestLoad.current) setLoadFailed(true);
    }
  }, [userId, refreshQueue]);

  useEffect(() => {
    void (async () => {
      const [cached, q, last, draft] = await Promise.all([readSnapshot(userId), readQueue(), readPicked(userId), readDraft()]);
      setSnapshot(cached);
      setQueue(q);
      setPicked(last);
      setText(draft);
      setLoaded(true);
      await chrome.action.setBadgeText({ text: '' });
      input.current?.focus();
      // Send what waited, then read what the app changed meanwhile.
      if (q.some((c) => c.userId === userId)) await sendQueue();
      await refreshQueue();
      await reload();
    })();
    const onStorage = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (changes[QUEUE_KEY]) setQueue((changes[QUEUE_KEY].newValue ?? []) as Change[]);
    };
    chrome.storage.onChanged.addListener(onStorage);
    const online = () => void sendQueue().then(reload);
    window.addEventListener('online', online);
    return () => {
      chrome.storage.onChanged.removeListener(onStorage);
      window.removeEventListener('online', online);
    };
  }, [userId, reload, refreshQueue]);

  const changeText = (value: string) => {
    setText(value);
    setNote(null);
    void writeDraft(value);
  };

  /** Sends now, and says so; or says the change is kept for later. */
  const sendAndTell = async (done: string) => {
    const sent = await Promise.race([sendQueue(), new Promise<false>((r) => setTimeout(() => r(false), SEND_WAIT_MS))]);
    setNote({ text: sent ? done : `${done} ${KEPT}` });
    if (sent) void reload();
  };

  const add = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!list) return;
    const lines = draftLines(text).slice(0, MAX_LINES);
    if (!lines.length) return;
    const result = addLines(current, list.id, lines, userId);
    if (!result.changes.length) return;
    await enqueue(result.changes);
    await refreshQueue();
    changeText('');
    input.current?.focus();
    const count = result.added.length + result.merged.length;
    let done = count === 1 ? `Added ${result.added[0]?.name ?? result.merged[0].name}.` : `Added ${count} items.`;
    if (count === 1 && result.merged.length === 1) {
      const m = result.merged[0];
      const q = formatQty(m.quantity, m.unit);
      done = onList.find((i) => i.id === m.id)?.done
        ? `${m.name} is back on your list.`
        : `${m.name} was already on your list${q ? `, now ${q}` : ''}.`;
    }
    await sendAndTell(done);
  };

  const onTick = async (item: Item, done: boolean) => {
    await enqueue([tick(item, done, userId)]);
    await refreshQueue();
    await sendAndTell(done ? `Ticked off ${item.name}.` : `${item.name} is back on your list.`);
  };

  const choose = async (id: string) => {
    setPicked(id);
    await writePicked(userId, id);
    input.current?.focus();
  };

  const signOut = async (anyway = false) => {
    if (waiting && !anyway) return setConfirmLeave(true);
    setLeaving(true);
    // Waiting changes stay, and go out when this account signs in again.
    await forgetLists(userId);
    const token = await forgetSession();
    if (token) void chrome.runtime.sendMessage({ revoke: token });
    onSignOut();
  };

  const keyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void add();
    }
  };

  const lineCount = draftLines(text).length;

  return (
    <main>
      <div className="sl-head">
        <Logo />
        <a className="sl-link" href={OPEN_APP_URL} target="_blank" rel="noopener">
          Open app
        </a>
      </div>

      {current.lists.length > 1 && list && (
        <label className="sl-picker">
          <span>List</span>
          <select value={list.id} onChange={(e) => void choose(e.target.value)}>
            {current.lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      )}

      <form className="sl-add" onSubmit={add}>
        <label htmlFor="sl-text" className="sr-only">
          Add to {list?.name ?? 'your list'}
        </label>
        <textarea
          id="sl-text"
          ref={input}
          rows={lineCount > 1 ? Math.min(lineCount, 5) : 1}
          placeholder={list ? `Add to ${list.name}, like "2 milk"` : 'Getting your list…'}
          value={text}
          onChange={(e) => changeText(e.target.value)}
          onKeyDown={keyDown}
          disabled={!list}
          maxLength={6000}
        />
        <button type="submit" className="sl-btn" disabled={!list || !lineCount}>
          {lineCount > 1 ? `Add ${lineCount}` : 'Add'}
        </button>
      </form>
      {lineCount > 1 && <p className="sl-hint">Each line becomes one item.</p>}
      <NoteLine note={note} />

      <section aria-labelledby="sl-tobuy">
        <h2 id="sl-tobuy">
          To buy <span className="count">{toBuy.length}</span>
        </h2>
        {loaded && !toBuy.length && (
          <p className="sl-empty">{list ? 'Nothing left to buy on this list.' : loadFailed ? "Your lists can't be read right now." : 'Loading your list…'}</p>
        )}
        {byAisle(toBuy).map((group) => (
          <div key={group.id} className="sl-aisle">
            <h3>{group.name}</h3>
            <ul>
              {group.items.map((item) => (
                <ItemRow key={item.id} item={item} onTick={onTick} />
              ))}
            </ul>
          </div>
        ))}
      </section>

      {inCart.length > 0 && (
        <section>
          <button type="button" className="sl-cart" aria-expanded={showCart} onClick={() => setShowCart(!showCart)}>
            In your cart <span className="count">{inCart.length}</span>
            <span aria-hidden="true">{showCart ? '▴' : '▾'}</span>
          </button>
          {showCart && (
            <ul>
              {inCart.map((item) => (
                <ItemRow key={item.id} item={item} onTick={onTick} />
              ))}
            </ul>
          )}
        </section>
      )}

      {confirmLeave ? (
        <div className="sl-warn" role="alert">
          <p>
            {waiting === 1 ? "1 change hasn't synced yet." : `${waiting} changes haven't synced yet.`} They will sync
            when you sign in here again.
          </p>
          <div className="row">
            <button type="button" className="sl-btn" onClick={() => setConfirmLeave(false)}>
              Stay signed in
            </button>
            <button type="button" className="sl-link" onClick={() => void signOut(true)} disabled={leaving}>
              Sign out anyway
            </button>
          </div>
        </div>
      ) : (
        <footer className="sl-foot">
          <span className="sl-sync">
            {waiting ? `${waiting} change${waiting === 1 ? '' : 's'} waiting to sync` : loadFailed ? 'Offline: showing your last copy' : ''}
          </span>
          <button type="button" className="sl-link" onClick={() => void signOut()} disabled={leaving}>
            Sign out
          </button>
        </footer>
      )}
    </main>
  );
}

function Popup() {
  const [userId, setUserId] = useState<string | null | undefined>(undefined);

  const check = useCallback(async () => setUserId((await storedUser())?.id ?? null), []);

  useEffect(() => {
    void check();
    const onStorage = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (changes[SESSION_KEY]) void check();
    };
    chrome.storage.onChanged.addListener(onStorage);
    return () => chrome.storage.onChanged.removeListener(onStorage);
  }, [check]);

  if (userId === undefined) return null;
  if (!userId) return <SignIn onSignedIn={check} />;
  return <Lists key={userId} userId={userId} onSignOut={() => setUserId(null)} />;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Popup />
  </React.StrictMode>
);
