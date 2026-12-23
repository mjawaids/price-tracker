# Compare data: catalogue, prices and plans

How SpendLess knows what things cost, where, and how it turns a list into a
"where to buy" plan. Schema: `supabase/migrations/20261005000000_compare_catalog.sql`
(+ `20261005000100_compare_copy_personal_data.sql`, `20261005120000_compare_import.sql`).
Logic: `src/lib/compare/`. Store imports: `docs/data-sources.md`.

## The idea in one paragraph

A list item ("bread") is matched to products ("Dawn Milky Bread 800g"), products
have prices at stores, and the optimizer picks the cheapest way to buy the whole
list — delivery fees and minimum orders included. Prices come from store imports,
from people's own entries, and from receipts. Shared prices are live in
**Karachi** first; everywhere else Compare runs on the user's own stores and prices.

## Tables (`spendless` schema)

| Table | What it holds | Who can write |
|---|---|---|
| `regions` | Cities. `status`: `live` (shared prices on) or `gathering` (personal mode) | Migrations only |
| `catalog_stores` | Stores. `owner_id NULL` = public; otherwise private to that user. Public stores belong to a region. `kind` `online` or `physical`; a public `physical` store is a shared in-store shop (`<chain> · <area>`, no delivery): a chain's **branch** from `scripts/seed/branches/` (same `chain` as the chain's online store), or a shop people shared (`branch_suggestions`; any shop, independent ones too). `delivery_rule` jsonb (+ optional `minOrder`) | Users: their own private rows. Public rows: scripts only |
| `catalog_products` | Products with structured `brand`, `item_type`, `variant`, size (`size_value` + `size_unit` of one unit, `pack_count`); `match_key` (set by the importer: the same product at two stores → one row; `''` = not confident, or held apart because its price is unlike the others with that key; see `docs/data-sources.md`); `status` `active`, `merged` (a duplicate: `merged_into` = the product it became) or `retired` (hidden: not a real product, e.g. an imported "#N/A", or one we don't list: tobacco and nicotine); see "Duplicate products" | Same as stores |
| `price_reports` | **Append-only** observations: price (one pack), `observed_at`, `source`, `status`. `user_id NULL` = system source; `copy_of` = the report a product merge copied this one from | Users add their own (user sources only); read and delete only their own; nobody updates |
| `current_prices` | The price shown per (store, product), derived from reports; `n_reports = 0` = no price any more (tombstone); `disputed` = people say it's wrong (see below) | Only the trigger |
| `user_stores` | "My stores" (empty = the default set: the city's public online stores + your private ones; shared in-store shops count only once picked, or once your own shop moved into one) | Owner |
| `branch_suggestions` | A user's own in-store shop suggested as a shared one: `store_id` (theirs; NULL once deleted), `region_id`, `chain` + `area` (the shared name, plain text only), `chain_key` / `area_key` (`spendless.place_key`, set by the insert trigger), `status` `open` → `promoted` (`promoted_store_id`) or `declined`, `decided_at` | Owner adds (their own open in-store shop in a live city; at most 10 waiting) and withdraws while `open`; nobody updates; the decision is the nightly job's |
| `item_preferences` | A user's "usual" per list item name: `mode` (`exact`: only `product_ids` / `brand_size`: any product of a similar size from the brands of `ref_product_id` and `product_ids` — one brand, or several picked in "Which milk?" / `any_size`: any brand, similar size), `product_ids`, `ref_product_id` | Owner |
| `plans` | Plans applied to a list (totals, savings) — powers "saved this month" | Owner |
| `store_listings` | The importer's memory: each store's own product id → our product, last price, when checked, `included` (false = an aisle we leave out), `moved_from` (the product the listing last left) | Importer only; clients can't read it |
| `import_runs` | One row per store per import run: counts and a short status code | Importer only; clients can't read it |
| `reporter_trust` | How much each person's prices count: `weight` 0.5–1.2 (no row = 1), `compared`, `agreed` (see "Reporter trust") | The nightly job only; clients can't read it |
| `product_merges` | One row per product merge: `from_id` → `into_id`, `rule` (`same-name`, `import`, `same-key`, `near-name`, `reported` nightly; `approved` by the owner), `moved` (what moved, for undo), `undone_at` (an undone merge keeps that pair apart), `undo_reason` (`store-lists-both`, `prices-apart`, `people`, `owner`) | The merge script only; clients can't read it |
| `duplicate_reports` | A person says two shared products are one (`kind = 'same'`) or that a merged one isn't (`'not_same'`): `user_id`, `product_id`, `other_id`, `withdrawn_at`; one live report per person per pair and kind | Owner adds (30 submissions a day, withdrawn ones included), reads, and withdraws their own (marks `withdrawn_at`; no delete); the nightly job counts live ones |
| `list_items` (+cols) | `plan_store_id`, `plan_product_id`, `plan_price`; `product_id` = product pinned on the item | Owner (synced offline like the rest of the list) |

Everything a user creates is **private** unless it's explicitly promoted to public —
by an admin job with the owner's consent, or by the user suggesting their shop as a
shared one (see "Shared shops" below).
The existing per-user `products` / `stores` rows were copied into `catalog_*` as
private rows with the **same ids** (their prices became `manual` reports).

## How a price is decided

`current_prices` is rebuilt by `spendless.refresh_current_prices()` (a SECURITY
DEFINER trigger function — it has to read everyone's reports — with a pinned
`search_path` and EXECUTE revoked from client roles) once per statement that
inserts, updates or deletes reports:

- **Weighted median** of accepted, non-dispute reports from the last **30 days**;
  if there are none, the latest report stands (the app labels it as old).
- Weight = source × recency × reporter trust. Source: `feed`/`receipt` 1.0, `import`
  0.9, `trip`/`confirm` 0.8, `manual` 0.6. Recency halves every 10 days. Trust is the
  person's `reporter_trust.weight` (1 without a row, and for system sources).
- The newest report decides availability (out of stock).
- `confidence` = the summed weight (capped at 1); `n_reports` = reports counted.
- A pair whose last counted report is retracted (or rejected) isn't deleted: it
  becomes a **tombstone** (`n_reports = 0`, no price, `updated_at` bumped), because
  apps sync this table by `updated_at` and can't see a row that's gone. A new
  report revives it. Readers treat `n_reports = 0` as "no current price".
- **Held prices that others agree with count.** First (at trigger depth 1 only, so its
  own update just recomputes), a `pending` report at a changed pair becomes `accepted`
  when someone else — another person, or the store's import (`user_id NULL`) — has an
  accepted or pending, non-dispute report there within **10%** of it, observed within
  **14 days** of it. Two held reports that agree accept each other. The check runs from
  the few pending reports (`price_reports_pending_idx`), so a bulk import stays fast.
  This is the only way a report's status changes.
- **Disputed**: `disputed` is true when at least **2 different people** sent a
  `dispute` report for the pair after its newest counted report (within the last 30
  days). Any newer counted report clears it (for imported prices, the next daily
  import, which moves its report's `observed_at` forward); a tombstone resets it.

The app overlays the user's **own** latest report (last 30 days, `pending` ones
included) when it's at least as new as the shared price, so what you entered is what
you see, even before anyone else agrees.

## Quality and anti-spam (server-side)

Enforced in RLS and in `spendless.price_reports_before_insert()`:

- Users can't edit or delete public stores/products, and can't write anyone else's rows.
- Reports: only for stores/products the user can see, only user sources
  (`manual`, `trip`, `confirm`, `dispute`, `receipt` — never `import`/`feed`),
  `observed_at` within the last 90 days and not in the future, price 0 < p < 10M.
- **Rate limit**: 500 reports per user per day.
- **Corrections**: a new report for the same store and product within 10 minutes
  replaces the previous one.
- **Outliers**: at a public store, a report more than 40% away from the current
  price is stored as `pending` and not counted until someone else agrees (see "How a
  price is decided"). The insert returns `pending` before the statement's trigger may
  accept it, so the app reads the status again by id (`api.settledStatus`).
- **Disputes** (`source 'dispute'`, "Wrong price?" in the app) carry the price the
  person was shown, skip the outlier check and never count as a price; they only mark
  a price as disputed (above). A dispute within 10 minutes of the person's own report
  for the pair replaces it, like any correction (the app hides "Wrong price?" on the
  user's own prices).

### Reporter trust

`scripts/seed/reporter-trust.ts` + `reporter-trust.sql` run nightly
(`.github/workflows/reporter-trust.yml`, 02:53 Karachi; a manual run rolls back unless
*apply* is ticked; the log shows counts only). For each person, their prices at public
stores from the last **90 days** (user sources; accepted, or held and unconfirmed for
14+ days) are compared with **other** people's accepted prices for the same store and
product within ±14 days (imports included). A price **agrees** when at least half of
those are within 15% of it — a vote, so one person's wrong prices can't drag the
reference. With fewer than **5** comparable prices the weight stays 1; otherwise
`s = (agreed + 3) / (compared + 4)` and `weight = clamp(0.5, 1.2, 1 + 2 × (s − 0.75))`.
People with nothing left to compare go back to 1 (row deleted). A new weight applies
the next time a pair's price is worked out (any new report there); the job never
touches reports. Weights are never shown, and no client can read the table.

## Duplicate products

Stores name the same product differently ("Dayfresh Milk Lactose Free 200ml Tetra",
"Day Fresh Milk Lactose Free 200Ml (Dayfresh)"). The catalogue fixes this **on its own:
no person reviews merges**. Rules merge only what they're sure of, people's reports add
evidence, and an automatic merge that later evidence contradicts is undone.

**At import**, listings from different stores join one product when their `match_key`
agrees (`docs/data-sources.md`). The key compares brands by `brandId` ("Day Fresh" =
"Dayfresh") and variants by `variantKey` ("Flv", "Tetra", "Capped" left out; "full fat"
= "full cream"). Keys carry a version (`k2|…`). A product whose key predates the current
format is re-keyed in place, so a format change never splits or strands products. A
listing that moves to another product records the one it left
(`store_listings.moved_from`).

**Nightly**, after the import, `scripts/seed/merge-products.ts --auto` runs as the
database owner, with the importer's lock:
1. **Undo first** (`unmerge-find.sql`, at most 50 a night). An automatic merge
   (`same-name`, `import`, `same-key`, `near-name`, `reported`) at least a day old is
   undone when:
   - a store now lists both as separate items under different names (`store-lists-both`);
   - the listings it moved sell for more than 1.6× (or under 1/1.6) what the product's
     other listings do (`prices-apart`);
   - enough people said *Not the same product*, more than said they're the same
     (`people`).

   The reason is kept in `product_merges.undo_reason`.
2. **Merge** (`merge-auto.sql`, one transaction). Every rule needs both products public
   and active, and never a pair whose merge was undone (except `reported` after a
   `people` undo, below):
   - `same-name`: the exact same name (case and spaces aside), size and pack, real
     words in the name, both priced, medians within 25%;
   - `import`: a product every store listing has left (the importer re-matched them by
     key) merges into where they went, when the names agree (as below) and prices are
     within 3×;
   - `same-key`: the same `match_key` **and the same name words**. That's
     `productName.ts` `nameWords`: brand, sizes, counts, pack and filler words aside,
     in any order. "Shan Ginger Paste" and "Shan Garlic Paste" share a key but not
     their words. Also required: never listed together at one store, no pack clash,
     both priced, medians within 25%;
   - `near-name`: the same key but for the variant, and name words that differ only by
     a slip or two ("Malai Kulfa" / "Kulfi", "Danerdar" / "Danedar"). A slip is one
     letter changed, added, dropped or swapped, in words of 5+ letters, with the rarer
     word used by at most 3 products ("Greek" / "Green" are both common: two products).
     Medians within 15%;
   - `reported`: enough people (below) said the two are one product, more than said
     they aren't. Same size (±2%),
     brand and type (or one unknown), never listed together at one store, no pack
     clash, medians within 25% (or one unpriced).

   The candidates for `import`, `same-key` and `near-name` are found in TypeScript
   (`scripts/seed/duplicates.ts`) and checked again in SQL. In each pair the product
   with the most store listings (then the oldest) stays. For `import`, the product the
   listings went to stays.
   A **pack clash** is pouch / refill / stand-up against jar / bottle / tin / can / glass,
   or pouch against tetra (fresh milk isn't UHT). Junk names ("#N/A", "null", no
   letters) are retired.

**People's reports** (`duplicate_reports`): on a product page, *Same as another
product?* (`kind = 'same'`) or, under "Also sold as", *Not the same product?* on a
product merged into it (`kind = 'not_same'`). There is no moderator, so the safety nets
are in the rules (`scripts/seed/duplicate-votes.sql`, shared by the merge and the undo):
- **Only real contributors count**: an account at least 7 days old, confirmed, not
  anonymous, banned or deleted; a `reporter_trust` weight not below 1; and accepted
  prices for at least 3 products in the last 60 days (merge copies and "wrong price"
  reports aside) — the same bar as suggesting a shared shop. Throwaway accounts can
  report, but their reports never decide anything.
- **The majority decides**: per pair, people whose newest report says "same" against
  those whose newest says "not the same". A merge needs at least
  `PRODUCT_MERGE_MIN_PEOPLE` (repository variable, 2–50, default 3) saying "same" *and*
  more than say "not the same"; an undo the other way round. The app never says the
  number.
- **A split isn't a lock**: a pair people split stays apart for every automatic rule and
  the importer, but people can join it again with "same" reports made after the split,
  by the same majority. A split on store evidence (`store-lists-both`, `prices-apart`) or
  by the owner is for good.
- **Even then, nothing that reads as different merges**: a reported pair still needs the
  same size, brand and type and prices that agree (above).
- One live report per person per pair and kind; at most 30 submissions a day, and a
  withdrawn report still counts toward that (*Undo* marks it `withdrawn_at`, never deletes
  it), so withdrawing and resubmitting can't get around the cap. People read and withdraw
  only their own; a withdrawn report can't be brought back or changed, and the nightly
  job ignores it.

The repository variable `PRODUCT_MERGES_PAUSED` = `true` makes the whole nightly step a
dry run. Optional owner tools, never required: *Catalog jobs* → `merge-products` (a list
of likely duplicates the rules leave alone, and merging pairs from it) and
`unmerge-product` (undo one; reason `owner`).

What a merge of `from` into `into` does:
- its store listings move to `into` (the importer prices them there; listings of one
  store on one product are priced by the in-stock one, the cheaper if both are);
- per store and person, `from`'s latest accepted report is copied onto `into` (a new
  row with `copy_of`, never a moved one: reports stay append-only; a person's copy more
  than 40% from `into`'s price there is held, as theirs would be; `created_at` at least
  25 hours back, so it never counts toward their daily limit). Retracting the original
  deletes the copy, and Your contributions counts it once;
- one out-of-stock import report on `from` where it was in stock, so apps drop it at
  their next sync;
- everyone's list items (pinned and planned) and usuals move to `into`;
- `from` is marked `merged` with `merged_into`, and `product_merges` records it.

An undo puts back what moved where nothing has changed it since, deletes the copied
prices and keeps the pair apart. In people's usuals only the merged product goes back
(into its old place in the list, or added back when the merge had folded it into the
other), so anything they added or changed since the merge stays. The nightly rules skip the pair, and so does the
importer's key match (only people's newer reports can join a pair people split).

Anything still carrying a merged id lands on the product it became: the triggers on
`list_items`, `item_preferences` and people's `price_reports` call
`spendless.canonical_product()` (an offline list, a queued price check, an old app). The
app hides merged and retired products, reads a merged id as its product (pins, usuals,
plans, remembered receipt lines, product pages) and loads the products merges lead to.

## Matching a list item to products (`src/lib/compare/`)

| File | Job |
|---|---|
| `itemTypes.ts` | Curated item types ("milk", "masoor-daal") with English + romanized-Urdu keywords, a price display unit, an optional parent type, whether brand swaps are suggested by default (off for personal care, baby, pharmacy), and an optional `minUnits` (eggs: 6; a name like "Egg Pudding 78g" or "Surprise Egg 1 Unit" is then read as another type or none, and a count of pieces that meets it settles the type in another aisle when the name names nothing else and the aisle isn't snacks or frozen food: "Egg 12Pcs Classic" under Breakfast is eggs, "Chicken Egg Roll 6 Pcs" and "Easter Eggs 6 Pcs" under Chocolates aren't); `modifierWords()` keeps the words that tell products of a type apart ("shami" in "shami kabab") |
| `productName.ts` | Name → brand, item type, variant, size, pack ("Olper's Milk Full Cream 1Ltr x 12" → Olper's · milk · Full Cream · 12 × 1000 ml; "Shan Shami Kabab Masala 50g+50g" → Shan · kebab · Shami Masala · 2 × 50 g; "Omega 3 Eggs 12 Pieces" → 12 eggs, not 3); `learnBrands()` for imports. The item type is the most specific phrase, then the head noun, nudged by a category hint (the store's aisle, one category or several); with a hint, a type word after the size counts as the flavour ("Galaxy Chocolate Minis 137.5gm Cookie Crumble" is chocolate; without a hint, e.g. a receipt line or a typed name, the name is read as before: "Nestle Mango 1L Juice" is juice), and a chocolate, nut, jelly or honey word after a biscuit or cake word is the flavour ("Prince Biscuit Chocolate"), as is a milk or fruit word naming that flavour ("Fox Cookies 175gm Milk Chocolate" is biscuits, not milk); "chocolate chip", "puff pastry" and "cookies 'n' cream" are set aside when the rest of the name names a type ("Chocolate Chip Cookies" is biscuits, "Puff Pastry Patti" is samosa patti); with a hint, a type read from the phrase alone isn't confident, except cookies 'n' cream where the aisle agrees ("Oreo Cookies n Creme" and "Pocky Sticks Cookies&Cream" under Biscuits or snacks are biscuits); brand learning never takes them for a brand; `typeConfident` is false for a type outside the hint read from one word ("Bisconni Cocomo Milk 24s Box" in a biscuit aisle), and such a type is never stored or filled in |
| `units.ts` | Size labels, unit prices (per 100 g / kg / L / piece / dozen), "similar size" (±15%), packs needed for "atta 10 kg" |
| `resolve.ts` | `profileProduct()` reads a product's missing brand, type and size from its name; a missing type only when it fits the product's category (`categories.ts` `categoryId`: a shared product's id or a person's "Dairy & Eggs"; exact names only; free text like "Groceries" or "Meat & Dairy" gives no hint), so a product the importer left untyped on purpose doesn't land in "Which milk?" / "Which potatoes?". `sameProductKey()`: brand id + type + total size + variant key, the key the item choice sheet groups one product's copies at different stores by. Brands compare by `brandId()` everywhere ("Day Fresh" = "Dayfresh" = "DayFresh"), so a brand typed or picked in one spelling also finds the others; `variantKey()` drops words that don't tell products apart ("Flv", "Flavour", "Tetra", "Capped", pack words; "liquid" for milk) and writes synonyms one way ("full fat" = "full cream", "lowfat" = "low fat"). List item → acceptable products + priced options (a `brand_size` usual allows each of its brands, `usualBrands()`). Order: pinned product → the user's usual → brand/words named in the text → item type with an *assumed* default (last bought, else the product most of your stores carry) → not compared |
| `optimizer.ts` | Tries every set of 1–4 stores (best 12 candidates), assigns each item to its cheapest store in the set, then moves items while it lowers the total (crossing "free over X", meeting minimum orders). Returns *cheapest*, *fewer stops* (2+ stores, fewer than cheapest), *one stop*, *delivered* (online stores only; hidden when it's the same stores as another choice), and a "buy it all at X" baseline for savings (the best single store other than the cheapest plan's only store) `applyMoves` re-prices a plan with a person's own picks (only those lines move). |
| `describe.ts` | Wording for the app: how an item was matched, how old a price is, delivery rules and notes |

## In the app

- `src/contexts/CompareContext.tsx` holds the catalogue for the user's city: public
  stores in the region plus the user's own, the products priced there plus the user's
  own, current prices, the user's reports from the last 30 days, usuals, "my stores"
  and this month's plans. Reads and writes go through `src/lib/compare/api.ts`.
- The snapshot is cached per user in IndexedDB (`spendless-catalog-<userId>`,
  `src/lib/compare/cache.ts`) so Where to buy works offline. Prices are pulled by
  `updated_at` since the last sync (tombstones remove a price); a full refresh runs
  when the city changes, after 24 hours, or when new stores appear. A refresh asked
  for while one is running is queued, not dropped, and a run whose city or user
  changed meanwhile is thrown away. Sign-out deletes the cache.
- "Stores considered" (`consideredStores`: what Where to buy compares, and the "your
  stores" prices on Prices, Search and product pages) = the user's picks
  (`user_stores`), else the **default set** (`defaultStoreIds`): every active store
  except shared in-store branches, i.e. the city's online stores plus the user's own.
  A branch counts once the user adds it to My stores (Compare → Stores → *Choose*, or
  *Add to My stores* on the branch) — a plan shouldn't send anyone across the city.
  A shared shop the user's own shop moved into is in the default set too (it replaced
  their own copy), so a user without picks keeps it in plans.
  Picks that equal the default set are saved as none, so new online stores still join.
  Branch prices still show everywhere else: a product page's "Other stores", the
  Add a price and receipt store pickers.
- Prices are fetched for every store in the snapshot, branches included, a few dozen
  store ids per request so the URL stays short (`fetchPrices`, `STORE_CHUNK`).
- **Disputed and held prices.** Where to buy (`resolve.ts`) and the lists of cheapest
  prices (`usePriced`: Prices, Search, product rows) leave a `disputed` shared price
  out; the user's own newer price at that store still counts. A product page still
  lists it under its store, last, with "Some people say this is wrong" and never as
  the best. On a shared store's price (not the user's own, not their own shop) a
  product page offers **Wrong price?** (`WrongPriceSheet`): the right price (a normal
  `manual` report, which may be held), "They don't sell it any more" (out of stock),
  or "It's wrong, I don't know the price" (a `dispute` report with the shown price).
  The user's own held report shows as theirs with "Only you for now".
- Before using a plan, a person can move single lines to another of the plan's stores
  or out of it (`optimizer.applyMoves`: nothing else is re-optimized; delivery is redone;
  a store below its minimum order is only warned about).
- *Use this plan* writes `plan_store_id` / `plan_product_id` / `plan_price` on each
  open item (through the offline Lists outbox) and inserts a `plans` row (with the
  edited totals when the plan was edited).
- The old Compare cart (`shopping_lists`) is turned into a list called "From Compare
  cart" once per user (flag `spendless-cart-migrated:<userId>` in localStorage), after
  the user's lists have synced and only if no list with that name exists.
- **Price checks while shopping** (Profile → Compare prices → *Ask for prices while
  I shop*, `features.askPrices`, on by default). Ticking an item that has a plan
  (`plan_store_id` + `plan_product_id`, an open store, a current price) shows "Was it
  Rs 210 at <store>?" under the tick toast (`PriceCheckToast`, 8 s): **Yes** sends a
  `confirm` report at the shown price; **No** opens "What did you pay?"
  (`PriceCheckSheet`) for a `trip` report (a price, or "They didn't have it" = no price,
  unavailable). Bought at another store (*Where you bought it*): the `trip` report goes
  to that store, never the planned one, which gets an out-of-stock report only when the
  user says it didn't have it; the item's plan moves to that store. It doesn't ask about
  the user's own price from today. When a tick
  leaves no open items for a store and two or more ticked ones there (last 12 hours)
  are unanswered, "Done at <store>" (`StoreDoneSheet`) lists them: right (`confirm`),
  changed or "wasn't there" (`trip`), "bought elsewhere" (nothing sent), one statement (`api.insertReports`, one row per
  store and product). *Not now* (with edits: "Discard your answers?" first) stops the
  questions for that store on that list for 12 hours. Answered items and *Not now* live
  in `spendless-price-checks:<uid>` (localStorage, 12 h). Both paths go through
  `CompareContext.checkPrices`; held answers get the usual "Saved for you" message.
- **Offline answers** wait in `spendless-price-queue:<uid>` (localStorage; at most 200,
  one per store and product, each with the time it was answered as `observed_at`; ones
  older than 7 days are dropped) and are sent on the `online` event or when Compare
  loads, all in one request. A request that never reached the server stays queued; if
  the database refuses it (a policy, the daily limit, a deleted store or product), that
  whole batch is dropped rather than retried. Both keys are
  deleted at sign-out (`CompareContext.clearLocalData`).
- **Age chips** (`AgeChip`, wording `ageChip()` in `describe.ts`, by local calendar day):
  fresh "Today" / "Yesterday" / "2 days", recent "5 days" … "4 wks" (up to 30 days), old
  "Old · Aug" / "Old · 2025". On product rows (Prices, Search, item choice), product
  pages, Where to buy store cards, a planned list's store sections, the Wrong price and
  price-check sheets and the receipt product picker.
- **Your contributions** (screen `contributions`, from the Contribute card and Profile →
  Your prices): totals from `spendless.my_contributions(p_month_start)` (SECURITY
  INVOKER, so RLS limits it to the user's reports: total, this month (by `created_at`),
  shops, and shared / held / private / out of stock / disputes / other, which add up),
  recent reports from `price_reports` 30 at a time (newest seen first, grouped by day and
  store, with a status chip), and **Remove** (asks first, then deletes the report and
  re-reads that price). Offline or when the read fails it shows the last 30 days kept on
  the device; removing needs a connection.
- Analytics events carry counts only (`plan_applied`, `price_reported`, `price_check`
  (from tick or summary: yes / changed / gone / queued counts), `price_check_sent`,
  `price_removed`,
  `cart_converted`, `receipt_read`, `receipt_failed` (with a reason like `nothing` or
  `pdf` and, for a PDF, a problem like `password`), `receipt_saved`, `receipt_undone`,
  `receipt_shared` (files, kind, read or dismissed), `branch_suggested` (whether the
  chain was picked or typed), `branch_suggestion_withdrawn`, `shared_shop_seen`
  (count)) — never names, prices, ids or receipt text.

## Regions

Seeded: Karachi (`live`), and Lahore, Islamabad, Rawalpindi, Faisalabad, Multan,
Hyderabad, Peshawar, Quetta (`gathering`). A city goes live by changing its
`status` in a migration once it has enough public stores and fresh prices.

## Where public data comes from

1. **The existing Panda Mart import** — promoted to public (Karachi) with its
   owner's consent by `scripts/seed/promote-store.ts` (manual GitHub Actions run).
   Its tobacco and nicotine products are retired (migration `20261223160000`); don't
   promote a store's products like these again.
2. **Daily online-store import** — Diamond, Imtiaz, Chase Up, Spar and Bin Hashim
   (Karachi; Hydri is paused), read politely once a day by `scripts/import/run.ts`
   (`.github/workflows/price-import.yml`). Each source, what we checked, and the
   stores we don't import are in `docs/data-sources.md`. Imports are `price_reports`
   with `user_id NULL` and `source 'import'`. While a price stays the same, the
   importer moves its latest import report's `observed_at` forward instead of adding
   a row every day, so "updated today" stays true and the table stays small. A listing
   that disappears gets one "out of stock" report.
3. **In-store branches** — the branches each chain publishes on its own website
   (Karachi: Imtiaz 14, Spar 6, Diamond Super Market 6; sources and what was left out
   in `docs/data-sources.md`). The reviewed list is `scripts/seed/branches/<city>.json`
   (fixed ids, so a re-run updates in place); `scripts/seed/add-branches.ts` validates
   it (UUIDs, lengths, unique ids and names, each `chain` must be a public online
   store's chain in that city) and writes it in one transaction, inserting or updating
   public `physical` stores only — never a private or online store, never a delete
   (closing one is `"status": "closed"`). Run it from *Actions → Catalog jobs*, job
   `add-branches`: first as a dry run (it lists new, changed, unchanged, and public
   branches in the city that aren't in the file), then with *apply* ticked. A branch
   has no prices until people add them (receipts match a branch by chain and area).
4. **People's prices** — while shopping, and from receipts (pictures, PDFs or text,
   read on the device; the file is never uploaded, and one shared to SpendLess from
   another app waits on the device only until it's read or dismissed). A receipt is saved by one call to
   `spendless.save_receipt` (SECURITY INVOKER: RLS and the report trigger apply as for
   any insert), which runs as one transaction: it makes a private product for each
   medicine that needs one — reusing the user's own active product with the same name,
   spaces and case ignored — then inserts the `source 'receipt'` reports, one per
   product, with `observed_at` = local noon of the receipt date (or now for today).
   All or nothing: the daily limit or a refused row saves no prices and leaves no new
   products behind. Medicines are the user's own private products, so their prices
   are visible to them only. What the user chose for a receipt line is remembered on
   the device only.
5. **Shared shops** — a user can suggest one of their own in-store shops as a shared
   one (the shop's sheet → *Share this shop*, or the receipt's "just for you" banner),
   naming the shop or chain and its area (`src/lib/compare/areas.ts`: the city's areas
   and the other ways people write them; names compare by `spendless.place_key`, whole
   keys only, so "DHA Phase VIII" = "dha ph 8" but Nazimabad ≠ North Nazimabad). Every
   night `scripts/seed/promote-suggestions.ts` (*Actions → Shared shops*) groups waiting
   suggestions by city + chain key + area key:
   - a shared in-store shop with the same keys exists → the suggestions **move into**
     it (no minimum: it's already shared);
   - a *closed* shared shop has those keys → they're **declined** (it was removed);
   - else, once enough different people (`SHARED_BRANCHES_MIN_PEOPLE`) count, a new
     shared shop `<chain> · <area>` is made (fixed id from its keys; at most 5 a run).
     A person counts when their account is at least 7 days old (email confirmed, not
     anonymous, banned or deleted — `auth.users` is shared with other apps), their shop
     was added at least 7 days ago, and they have accepted prices for at least 3
     products there in the last 60 days.
   A suggestion moves only after a day (time to withdraw it). Moving copies the
   person's latest accepted price per product there (last 60 days) to the shared shop as
   **new** `price_reports` rows — keeping their `user_id`, so they can still retract
   them, never shown with a name — with `created_at` at least 25 hours back (copies
   never count toward the daily limit) and fixed ids (re-runs add nothing). A copy more
   than 40% from the shop's current price, or from the middle of what two or more
   people paid, is held as `pending`. Their own products' prices stay visible to them
   only. Then the shared shop replaces the private one in My stores (only where it was
   picked) and on planned list items, the private copy is closed (kept, with its
   history), and the suggestion is `promoted`. The app shows "Your shop is now shared"
   once (Prices and Stores; seen ids in `spendless-shared-shop:<userId>`). Every run
   also re-points planned list items an offline device wrote back to a moved shop, and
   removes waiting suggestions whose shop was deleted or changed to online. Undo:
   *Catalog jobs* → `close-branch` (`docs/deployment.md`).

## Roadmap

- More import sources as feeds or partnerships allow (see `docs/data-sources.md`).
- Data quality is live: held prices that others agree with, disputes, reporter trust,
  price checks while shopping, age chips and Your contributions. Next: a readiness
  meter per city (below).
- Receipt import: screenshots, photos, PDFs, pasted text and "Share to SpendLess" are
  live (Compare → Contribute → Add a receipt, read on the device), with public in-store
  branches (Karachi) and shops people share; next till-receipt tuning on full-size
  photos.
- More cities: duplicate products are merged (nightly, or approved by the owner; see
  "Duplicate products"), and shops people share become shared ones. Next: a readiness
  meter per city; a small moderation queue once there's something to moderate.
