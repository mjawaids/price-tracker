import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../contexts/AppContext';
import { useLists } from '../../contexts/ListsContext';
import { useCompare } from '../../contexts/CompareContext';
import { useOnboarding } from '../../contexts/OnboardingContext';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { trackUserAction } from '../../utils/analytics';
import { useAuth } from '../../contexts/AuthContext';
import { InviteSheet } from './inviteSheet';
import { useHint } from '../../hooks/useHint';
import { applyMoves, OptStore, Plan, PlanLineInput, PlanSet } from '../../lib/compare/optimizer';
import { ResolvedItem } from '../../lib/compare/resolve';
import { choiceLabel, deliveryLabel, deliveryNote, minOrderNote } from '../../lib/compare/describe';
import { storeLink } from '../../lib/links';
import { AgeChip, Btn, CoachMark, EmptyState, Icon, Toast } from '../ui';
import { ItemChoiceSheet, StoreFormSheet, StoresSheet } from './compareSheets';
import { CompareNotice, FreshnessNote, StoreName } from './compareParts';
import { productSizeText, sectionLabel, splitStoreName } from './compareHelpers';
import { PlanLineSheet } from './planStoreSheet';
import { ProCard } from '../shell/ProCard';
import { usePlan } from '../../lib/plan';

type OptionId = 'cheapest' | 'oneStop' | 'delivered' | 'fewerStops';

function PlanSkeleton() {
  return (
    <div className="flex flex-col gap-3 px-4 pt-3" aria-busy="true" aria-label="Working out your plan">
      <div className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton rounded-[16px]" style={{ height: 76 }} />
        ))}
      </div>
      <div className="skeleton rounded-[22px]" style={{ height: 120 }} />
      <div className="skeleton rounded-[20px]" style={{ height: 180 }} />
    </div>
  );
}

export default function PlanScreen() {
  const app = useApp();
  const lists = useLists();
  const compare = useCompare();
  const onboarding = useOnboarding();
  const { compact } = useBreakpoint();
  const listId = (app.params.listId as string) || lists.activeList?.id || '';
  const list = lists.lists.find((l) => l.id === listId) ?? null;
  const { itemsForList } = lists;
  const items = useMemo(() => itemsForList(listId).filter((i) => !i.done), [itemsForList, listId]);

  const [option, setOption] = useState<OptionId>('cheapest');
  const [choiceFor, setChoiceFor] = useState<string | null>(null);
  // The person's own picks on this plan (item id → store id or 'anywhere'): only those
  // lines move (applyMoves). Kept while the screen is open, across the option tabs.
  const [moves, setMoves] = useState<Record<string, string>>({});
  const [lineFor, setLineFor] = useState<string | null>(null);
  const [storesOpen, setStoresOpen] = useState(false);
  const [storeForm, setStoreForm] = useState<'new' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // After a plan shows savings: one "invite a friend" card, until dismissed (per account, this device).
  const uid = useAuth().user?.id ?? '';
  const nudgeKey = `spendless-invite-nudge:${uid}`;
  const [inviteOpen, setInviteOpen] = useState(false);
  const [showInviteNudge, setShowInviteNudge] = useState(() => {
    try {
      return !!uid && !localStorage.getItem(nudgeKey);
    } catch {
      return false;
    }
  });
  const dismissInviteNudge = () => {
    setShowInviteNudge(false);
    try {
      localStorage.setItem(nudgeKey, '1');
    } catch {
      /* storage unavailable */
    }
  };

  // First "Where to buy": the short walkthrough; no city yet: ask for it.
  const { maybeStartCompareTour } = onboarding;
  useEffect(() => {
    maybeStartCompareTour();
  }, [maybeStartCompareTour]);
  // Counts only: how many items, whether the city has shared prices.
  useEffect(() => {
    if (typeof window !== 'undefined' && typeof window.gtag !== 'undefined') trackUserAction('plan_viewed', { items: items.length, live: compare.isLive });
    // Once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (compare.ready && !compare.regionChosen && compare.regions.length) setStoresOpen(true);
  }, [compare.ready, compare.regionChosen, compare.regions.length]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const { planFor } = compare;
  const result = useMemo(() => planFor(items), [planFor, items]);
  const { resolved } = result;
  // Free: the best single store and what splitting the list would save. The other plans,
  // and moving items between stores, are Pro.
  const { pro, loading: planLoading } = usePlan();
  const full = result.set;
  const set = useMemo<PlanSet>(() => {
    if (pro) return full;
    const single = full.cheapest && full.cheapest.stores.length > 1 ? full.oneStop : full.cheapest;
    return { ...full, cheapest: single, oneStop: null, delivered: null, fewerStops: null, savings: 0, baseline: single === full.cheapest ? full.baseline : null };
  }, [pro, full]);
  const split = !pro && full.cheapest && full.cheapest.stores.length > 1 ? full.cheapest : null;
  const byId = useMemo(() => new Map(resolved.map((r) => [r.item.id, r])), [resolved]);
  const { storeById } = compare;
  const planStores = useMemo(
    () =>
      result.storeIds
        .map((id) => storeById(id))
        .filter((st): st is NonNullable<typeof st> => !!st)
        .map((st): OptStore => ({ id: st.id, rule: st.deliveryRule, kind: st.kind })),
    [result.storeIds, storeById],
  );
  const lines = useMemo<PlanLineInput[]>(() => {
    const ids = new Set(result.storeIds);
    return resolved.map((r) => ({ key: r.item.id, options: r.options.filter((o) => ids.has(o.storeId)) }));
  }, [resolved, result.storeIds]);
  const edited = Object.keys(moves).length > 0;
  const edit = useCallback((p: Plan) => (edited ? applyMoves(p, lines, moves, planStores) : p), [edited, lines, moves, planStores]);

  const options = (
    [
      ['cheapest', set.cheapest],
      ['oneStop', set.oneStop],
      ['delivered', set.delivered],
      ['fewerStops', set.fewerStops],
    ] as [OptionId, Plan | null][]
  ).filter((o): o is [OptionId, Plan] => !!o[1]);
  // Our pick for the chosen option, and the plan with the person's own picks on top.
  const picked = options.find(([id]) => id === option)?.[1] ?? set.cheapest;
  const current = picked ? edit(picked) : null;
  const editedCheapest = set.cheapest ? edit(set.cheapest) : null;

  const assumed = resolved.filter((r) => r.status === 'assumed' && current?.covered.includes(r.item.id));
  const notCompared = resolved.filter((r) => r.status === 'unknown' || r.status === 'unpriced');
  const missingHere = current ? resolved.filter((r) => current.uncovered.includes(r.item.id)) : [];
  const hAssumed = useHint('assumed', assumed.length > 0);
  const hMyStores = useHint('myStores', compare.consideredStores.length > 6 && !compare.myStoreIds.length);

  const baselineStore = set.baseline ? compare.storeById(set.baseline.storeId) : undefined;
  // The baseline prices everything the cheapest plan covers, so it only compares
  // fairly with a plan that covers as much.
  const fullCover = (p: Plan | null) => !!p && !!set.cheapest && p.covered.length >= set.cheapest.covered.length;
  // Edited to cost more than our pick: say so, instead of the savings line.
  const overPick = edited && current && picked ? current.total - picked.total : 0;
  const savings = overPick <= 0.5 && current && set.baseline && fullCover(current) ? Math.max(0, set.baseline.total - current.total) : 0;
  const anywhere = Object.entries(moves)
    .filter(([key, to]) => to === 'anywhere' && byId.has(key))
    .map(([key]) => byId.get(key)!.item.name);
  // Where our pick put each line (for "Rs 15 more than Naheed").
  const pickedAt = new Map(picked ? picked.stores.flatMap((sp) => sp.lines.map((l) => [l.key, l.option] as const)) : []);
  const dates = current
    ? current.stores.flatMap((s) => s.lines.map((l) => compare.priceAt(s.storeId, l.option.productId)?.observedAt ?? '')).filter(Boolean)
    : [];

  const back = () => (app.canGoBack ? app.back() : app.tab('lists'));
  const use = () => {
    if (!current || !list) return;
    lists.applyPlan(
      list.id,
      current.stores.flatMap((s) => s.lines.map((l) => ({ itemId: l.key, storeId: s.storeId, productId: l.option.productId, price: l.option.total }))),
    );
    compare.recordPlan({
      listId: list.id,
      total: current.total,
      baselineTotal: set.baseline?.total ?? null,
      savings,
      storeCount: current.stores.length,
      itemCount: current.covered.length,
    });
    if (edited) track('plan_edited_applied', { moves: Object.keys(moves).length });
    back();
  };

  const optionText = (id: OptionId, p: Plan) => {
    const n = p.stores.length;
    const first = compare.storeById(p.stores[0]?.storeId ?? '')?.name ?? '';
    const where = n === 1 ? first : `${n} stores`;
    // A choice that leaves items out says so first: its total isn't comparable. (Items
    // the person sent to Anywhere don't count: every choice leaves them out.)
    const full = !!editedCheapest && p.covered.length >= editedCheapest.covered.length;
    const sub = full ? where : `${p.covered.length} of ${p.covered.length + p.uncovered.length} items`;
    const label = id === 'cheapest' ? 'Cheapest' : id === 'oneStop' ? 'One stop' : id === 'delivered' ? 'Delivered' : 'Fewer stops';
    return { label, sub, partial: !full };
  };
  const track = (action: string, details?: Record<string, unknown>) => {
    if (typeof window !== 'undefined' && typeof window.gtag !== 'undefined') trackUserAction(action, details);
  };
  /** A line to another store, or out of the plan; back to our pick's store drops the edit. */
  const moveLine = (key: string, to: string) => {
    const pick = pickedAt.get(key)?.storeId;
    const next = { ...moves };
    if (to === pick) delete next[key];
    else next[key] = to;
    setMoves(next);
    track('plan_item_moved', { from: 'plan', to: to === 'anywhere' ? 'anywhere' : 'store' });
    setLineFor(null);
    // The totals are at the top, often scrolled away: say the new one.
    const name = byId.get(key)?.item.name ?? 'It';
    const newTotal = picked ? compare.fmt(applyMoves(picked, lines, next, planStores).total) : '';
    setToast(
      to === 'anywhere'
        ? `${name} is out of this plan · total ${newTotal}`
        : `${name} moves to ${splitStoreName(compare.storeById(to)?.name ?? '')[0]} · total ${newTotal}`,
    );
  };

  const header = (
    <div className="sticky top-0 z-20 bg-paper flex items-center gap-3" style={{ padding: compact ? '14px 16px 8px' : '20px 28px 8px' }}>
      <button
        type="button"
        onClick={back}
        aria-label="Back to your list"
        className="grid place-items-center rounded-full bg-surface shadow-[inset_0_0_0_1px_var(--line)] shrink-0"
        style={{ width: 44, height: 44 }}
      >
        <Icon name="back" size={20} stroke={2.2} />
      </button>
      <div className="min-w-0">
        <h1 className="m-0 font-display font-extrabold text-[22px] tracking-[-0.02em]">Where to buy</h1>
        <div className="text-[13px] text-ink-soft leading-snug">
          {list?.name ?? 'Your list'} · {items.length} {items.length === 1 ? 'item' : 'items'}
          {compare.region ? ` · ${compare.region.name}` : ''}
        </div>
      </div>
    </div>
  );

  const sheets = (
    <>
      <ItemChoiceSheet item={choiceFor ? items.find((i) => i.id === choiceFor) ?? null : null} onClose={() => setChoiceFor(null)} onDone={setToast} />
      {lineFor && current && (
        <PlanLineSheet
          item={items.find((i) => i.id === lineFor) ?? null}
          options={lines.find((l) => l.key === lineFor)?.options ?? []}
          current={moves[lineFor] === 'anywhere' ? 'anywhere' : current.stores.find((sp) => sp.lines.some((l) => l.key === lineFor))?.storeId ?? null}
          ourPick={pickedAt.get(lineFor)?.storeId ?? null}
          inPlan={new Set(current.stores.map((sp) => sp.storeId))}
          onClose={() => setLineFor(null)}
          onPick={(storeId) => moveLine(lineFor, storeId)}
          onAnywhere={() => moveLine(lineFor, 'anywhere')}
          onChangeProduct={() => {
            setChoiceFor(lineFor);
            setLineFor(null);
          }}
        />
      )}
      <StoresSheet open={storesOpen} onClose={() => setStoresOpen(false)} onAddStore={() => setStoreForm('new')} />
      <InviteSheet open={inviteOpen} onClose={() => setInviteOpen(false)} from="plan" />
      <StoreFormSheet target={storeForm} onClose={() => setStoreForm(null)} />
    </>
  );
  const toastEl = toast && (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50" style={{ width: 'min(440px, calc(100vw - 32px))' }}>
      <Toast message={toast} icon="check" />
    </div>
  );

  const wrap = (body: ReactNode) => (
    <div className="min-h-full flex flex-col" style={{ maxWidth: compact ? '100%' : 860, margin: '0 auto' }}>
      {header}
      {body}
      {sheets}
      {toastEl}
    </div>
  );

  const moreItems = split ? split.covered.length - (set.cheapest?.covered.length ?? 0) : 0;
  const splitCard = split ? (
    <ProCard
      title={
        full.savings > 0.5
          ? `Save ${compare.fmt(full.savings)} by splitting this list`
          : moreItems > 0
            ? `Get ${moreItems} more ${moreItems === 1 ? 'item' : 'items'} by splitting this list`
            : 'Split this list across stores'
      }
      body={`Pro shows which of ${split.stores.length} stores to buy each item at, delivery included, and lets you change the plan.`}
    />
  ) : !pro && full.delivered ? (
    <ProCard title="Have it all delivered" body="Pro adds a plan that uses online stores only, and lets you change any plan." />
  ) : null;

  if (!compare.ready || planLoading) return wrap(<PlanSkeleton />);
  if (!items.length) {
    return wrap(<EmptyState icon="lists" title="Nothing to plan yet" body="Add a few items to your list, then come back to see where they’re cheapest." cta="Back to my list" onCta={back} />);
  }
  // Free, and no single store can take the order (minimum orders): only a split works.
  if (!set.cheapest && split) return wrap(<div style={{ padding: compact ? '8px 16px 32px' : '8px 28px 40px' }}>{splitCard}</div>);
  if (!set.cheapest) {
    const noStores = !compare.consideredStores.length;
    return wrap(
      <div className="flex flex-col gap-4" style={{ padding: compact ? '8px 16px 32px' : '8px 28px 40px' }}>
        {!compare.online && <CompareNotice icon="wifiOff" title="You’re offline" body="Connect to load prices. Your list still works." />}
        <EmptyState
          icon="tag"
          title={noStores ? 'Add the stores you shop at' : 'No prices for these items yet'}
          body={
            noStores
              ? compare.regionChosen && !compare.isLive
                ? `Shared prices aren’t live in ${compare.region?.name ?? 'your city'} yet. Add your stores and the prices you see, and Where to buy works for you right away.`
                : 'Pick your stores, then we’ll compare prices there.'
              : 'None of your stores have prices for these items yet. Add a price you’ve seen — it takes a few seconds.'
          }
          cta={noStores ? 'Choose stores' : 'Add a price'}
          onCta={() => (noStores ? setStoresOpen(true) : app.go('contribute'))}
        />
      </div>,
    );
  }

  return wrap(
    <>
      <div className="flex flex-col gap-4" style={{ padding: compact ? '6px 16px 24px' : '6px 28px 32px' }}>
        {!compare.online && <CompareNotice icon="wifiOff" title="You’re offline" body="This plan uses the prices saved on this device." />}

        {edited && (
          <div className="flex items-center gap-2.5 rounded-[14px] bg-[var(--backdrop)]" style={{ padding: '4px 4px 4px 14px' }}>
            <Icon name="edit" size={16} stroke={2.3} />
            <span className="flex-1 min-w-0 text-[13.5px] font-semibold" role="status">
              Edited · {Object.keys(moves).length} {Object.keys(moves).length === 1 ? 'change' : 'changes'}
            </span>
            <button
              type="button"
              onClick={() => setMoves({})}
              className="shrink-0 rounded-[10px] font-extrabold text-[13.5px] text-accent-ink"
              style={{ minHeight: 40, padding: '0 10px' }}
            >
              Back to our pick
            </button>
          </div>
        )}

        {options.length > 1 && (
          <div role="radiogroup" aria-label="Plan options" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(options.length, compact ? 3 : 4)}, minmax(0, 1fr))` }}>
            {options.map(([id, raw]) => {
              const on = picked === raw;
              const p = edit(raw);
              const t = optionText(id, p);
              const extra = editedCheapest && raw !== set.cheapest && !t.partial ? p.total - editedCheapest.total : 0;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setOption(id)}
                  className="text-left rounded-[16px] flex flex-col"
                  style={{
                    padding: '10px 11px',
                    minHeight: 76,
                    background: on ? 'var(--accent-wash)' : 'var(--surface)',
                    boxShadow: on ? 'inset 0 0 0 2px var(--accent)' : 'inset 0 0 0 1.5px var(--line)',
                  }}
                >
                  <span className={`text-[12px] font-extrabold ${on ? 'text-accent-ink' : 'text-ink-soft'}`}>{t.label}</span>
                  <span className="font-mono text-[15px] font-bold mt-0.5">{compare.fmt(p.total)}</span>
                  <span className={`text-[11.5px] leading-snug break-words ${t.partial ? 'text-warn-ink font-semibold' : 'text-ink-soft'}`}>
                    {extra > 0.5 ? `+${compare.fmt(extra)} · ${t.sub}` : t.sub}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {current && (
          <div className="bg-ink text-paper rounded-[22px]" style={{ padding: '18px 20px' }}>
            <div className="font-mono text-[11px] tracking-[0.14em] uppercase opacity-70">Estimated total</div>
            <div className="flex items-end justify-between mt-1 gap-3">
              <div className="font-mono text-[38px] font-bold tracking-[-0.04em] leading-none">{compare.fmt(current.total)}</div>
              <div className="text-right text-[12.5px] opacity-75 leading-snug">
                {compare.fmt(current.itemsTotal)} items
                <br />
                {current.deliveryTotal > 0 ? `+ ${compare.fmt(current.deliveryTotal)} delivery` : 'No delivery fees'}
              </div>
            </div>
            {overPick > 0.5 && (
              <div className="flex items-center gap-2 mt-3.5 text-[14px] font-semibold">
                <span className="grid place-items-center rounded-full bg-[var(--coach-chip)] shrink-0" style={{ width: 22, height: 22 }}>
                  <Icon name="plus" size={13} stroke={3} />
                </span>
                {compare.fmt(overPick)} more than our pick
              </div>
            )}
            {savings > 0.5 && baselineStore && (
              <div className="flex items-center gap-2 mt-3.5 text-[14px] font-semibold">
                <span className="grid place-items-center rounded-full bg-accent text-accent-on shrink-0" style={{ width: 22, height: 22 }}>
                  <Icon name="check" size={13} stroke={3} />
                </span>
                {compare.fmt(savings)} less than buying it all at {baselineStore.name}
              </div>
            )}
          </div>
        )}

        {splitCard}

        {savings > 0.5 && showInviteNudge && (
          <div className="flex items-center gap-3 rounded-[18px] bg-accent-wash" style={{ padding: '12px 6px 12px 14px' }}>
            <span className="grid place-items-center bg-surface shrink-0" style={{ width: 40, height: 40, borderRadius: 12 }}>
              <Icon name="users" size={19} color="var(--accent-ink)" stroke={2.1} />
            </span>
            <div className="flex-1 min-w-0">
              <div className="font-extrabold text-[15px] leading-snug">Know someone who shops here?</div>
              <div className="text-[13px] text-ink-soft leading-snug">Send them SpendLess. Lists are free.</div>
            </div>
            <button
              type="button"
              onClick={() => {
                setInviteOpen(true);
                dismissInviteNudge();
              }}
              className="shrink-0 rounded-full bg-accent text-accent-on font-extrabold text-[14px]"
              style={{ minHeight: 44, padding: '0 14px' }}
            >
              Invite
            </button>
            <button
              type="button"
              onClick={dismissInviteNudge}
              aria-label="Not now"
              className="shrink-0 grid place-items-center rounded-full text-ink-soft"
              style={{ width: 44, height: 44 }}
            >
              <Icon name="x" size={17} stroke={2.2} />
            </button>
          </div>
        )}

        {assumed.length > 0 && (
          <section aria-labelledby="picked" className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 id="picked" className={`m-0 ${sectionLabel}`}>
                We picked these for you
              </h2>
              <button type="button" onClick={() => app.openSheet('help', 'brands')} aria-label="How we pick products" className="grid place-items-center rounded-full text-ink-soft" style={{ width: 40, height: 40 }}>
                <Icon name="bulb" size={17} stroke={2.2} />
              </button>
            </div>
            <div className="rounded-[18px] bg-surface shadow-card overflow-hidden">
              {assumed.map((r, i) => (
                <button
                  key={r.item.id}
                  type="button"
                  onClick={() => {
                    onboarding.markHintSeen('assumed');
                    setChoiceFor(r.item.id);
                  }}
                  className="w-full flex items-center gap-3 text-left"
                  style={{ padding: '12px 14px', minHeight: 56, borderTop: i ? '1px solid var(--line)' : 'none' }}
                >
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold text-[15px]">{r.item.name}</span>
                    <span className="block text-[13px] text-ink-soft line-clamp-2 break-words">{choiceLabel(r)}</span>
                  </span>
                  <span className="text-[13px] font-extrabold text-accent-ink">Change</span>
                </button>
              ))}
            </div>
            {hAssumed.show && <CoachMark text={hAssumed.text} onDismiss={hAssumed.dismiss} onHideAll={hAssumed.hideAll} arrow="up" />}
          </section>
        )}

        {current && (
          <div className="grid gap-3" style={{ gridTemplateColumns: compact ? '1fr' : '1fr 1fr' }}>
            {current.stores.map((sp) => {
              const store = compare.storeById(sp.storeId);
              if (!store) return null;
              const note = deliveryNote(store.deliveryRule, sp.subtotal, compare.fmt);
              // Only an edited plan can fall short of a minimum order: warn, don't block.
              const short = minOrderNote(store.deliveryRule, sp.subtotal, compare.fmt);
              const link = store.kind === 'online' ? storeLink(store.website) : null;
              return (
                <article key={sp.storeId} className="bg-surface rounded-[20px] shadow-card overflow-hidden flex flex-col">
                  <header className="flex items-center gap-2.5 border-b border-line" style={{ padding: '14px 16px 12px' }}>
                    <div className="flex-1 min-w-0">
                      <StoreName store={store} className="font-display font-bold text-[18px]" />
                      <div className="text-[12.5px] text-ink-soft">{deliveryLabel(store.deliveryRule, compare.fmt, store.kind)}</div>
                    </div>
                    {link ? (
                      <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[13px] font-extrabold no-underline text-accent-ink" style={{ minHeight: 44 }}>
                        Open
                        <Icon name="arrowR" size={14} stroke={2.6} />
                        <span className="sr-only">{store.name} (opens in a new tab)</span>
                      </a>
                    ) : (
                      <span className="font-mono text-[12px] text-ink-soft">
                        {sp.lines.length} {sp.lines.length === 1 ? 'item' : 'items'}
                      </span>
                    )}
                  </header>
                  <ul className="list-none m-0" style={{ padding: '4px 16px' }}>
                    {sp.lines.map((l) => {
                      const r = byId.get(l.key) as ResolvedItem | undefined;
                      const product = compare.productById(l.option.productId);
                      const size = product ? productSizeText(product) : '';
                      const seen = compare.priceAt(sp.storeId, l.option.productId)?.observedAt;
                      // Moved here by the person: "Rs 15 more than Naheed".
                      const was = moves[l.key] ? pickedAt.get(l.key) : undefined;
                      const wasName = was ? splitStoreName(compare.storeById(was.storeId)?.name ?? '')[0] : '';
                      const diff = was ? l.option.total - was.total : 0;
                      return (
                        <li key={l.key} className="flex items-start justify-between gap-3" style={{ padding: '8px 0' }}>
                          <button
                            type="button"
                            onClick={() => (pro ? setLineFor(l.key) : setChoiceFor(l.key))}
                            aria-label={`${r?.item.name ?? 'Item'}: ${pro ? 'change where to buy it' : 'change the product'}`}
                            className="flex-1 min-w-0 text-left"
                          >
                            <span className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[14.5px] font-semibold">{r?.item.name}</span>
                              {moves[l.key] && (
                                <span className="rounded-full bg-accent-wash text-accent-ink text-[11px] font-extrabold" style={{ padding: '2px 7px' }}>
                                  Your pick
                                </span>
                              )}
                            </span>
                            <span className="block text-[12.5px] text-ink-soft line-clamp-2 break-words">
                              {product?.name}
                              {size && product && !product.name.toLowerCase().replace(/\s+/g, '').includes(size.toLowerCase().replace(/\s+/g, '')) ? ` · ${size}` : ''}
                              {l.option.packs > 1 ? ` · ${l.option.packs} × ${compare.fmt(l.option.unitPrice)}` : ''}
                              {was && wasName
                                ? Math.abs(diff) < 0.5
                                  ? ` · same as ${wasName}`
                                  : ` · ${compare.fmt(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${wasName}`
                                : ''}
                            </span>
                          </button>
                          <span className="shrink-0 flex flex-col items-end gap-[3px]">
                            <span className="font-mono text-[14px] font-bold">{compare.fmt(l.option.total)}</span>
                            {seen && <AgeChip observedAt={seen} />}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="flex-1" />
                  {note && (
                    <div
                      className={`mx-4 rounded-[12px] text-[13px] font-semibold leading-snug ${note.good ? 'bg-accent-wash text-accent-ink' : 'bg-warn-wash text-warn-ink'}`}
                      style={{ padding: '9px 12px' }}
                    >
                      {note.text}
                    </div>
                  )}
                  {short && (
                    <div
                      role="note"
                      className={`mx-4 flex gap-2.5 items-start rounded-[12px] bg-danger-wash text-danger text-[13px] font-bold leading-snug ${note ? 'mt-2' : ''}`}
                      style={{ padding: '9px 12px' }}
                    >
                      <Icon name="alert" size={16} stroke={2.3} className="shrink-0 mt-px" />
                      <span>{short}</span>
                    </div>
                  )}
                  <footer className="flex justify-between border-t border-dashed border-line mt-2.5 font-extrabold" style={{ padding: '12px 16px 14px' }}>
                    <span>Store total</span>
                    <span className="font-mono">{compare.fmt(sp.total)}</span>
                  </footer>
                </article>
              );
            })}
          </div>
        )}

        {missingHere.length > 0 && (
          <div className="rounded-btn bg-warn-wash text-warn-ink text-[13.5px] leading-snug" style={{ padding: '12px 14px' }}>
            <strong>Not at these stores:</strong> {missingHere.map((r) => r.item.name).join(', ')} — they stay on your list to buy anywhere.
          </div>
        )}
        {anywhere.length > 0 && (
          <div className="rounded-btn bg-surface shadow-[inset_0_0_0_1.5px_var(--line)] text-[13.5px] leading-snug text-ink-soft" style={{ padding: '12px 14px' }}>
            <strong className="text-ink">You’ll buy anywhere:</strong> {anywhere.join(', ')} — {anywhere.length === 1 ? 'it stays' : 'they stay'} on your list, outside the plan.
          </div>
        )}
        {notCompared.length > 0 && (
          <div className="rounded-btn bg-surface shadow-[inset_0_0_0_1.5px_var(--line)] text-[13.5px] leading-snug text-ink-soft" style={{ padding: '12px 14px' }}>
            <strong className="text-ink">Not compared:</strong> {notCompared.map((r) => r.item.name).join(', ')} — no prices at your stores yet. They stay on your list.
          </div>
        )}
        <FreshnessNote dates={dates} onHelp={() => app.openSheet('help', 'prices')} />
        {hMyStores.show && <CoachMark text={hMyStores.text} onDismiss={hMyStores.dismiss} onHideAll={hMyStores.hideAll} arrow="down" arrowLeft={60} />}
      </div>

      <div className="flex-1" />
      <div className="sticky bottom-0 z-10 bg-paper border-t border-line safe-bottom flex flex-col gap-1.5" style={{ padding: '12px 16px 14px' }}>
        <Btn full size="lg" onClick={use} disabled={!current || !list}>
          {pro ? 'Use this plan' : 'Use this store'}
        </Btn>
        <button
          type="button"
          onClick={() => {
            onboarding.markHintSeen('myStores');
            setStoresOpen(true);
          }}
          className="text-[14px] font-bold text-ink-soft"
          style={{ minHeight: 44 }}
        >
          Stores considered: {compare.consideredStores.length} · Edit
        </button>
      </div>
    </>,
  );
}
