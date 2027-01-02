# SpendLess (price-tracker)

Mobile-first shopping app with two sections:
- **Lists** (default): quick grocery/shopping lists — type "bread" or "2 milk" and
  go; no brand/size needed. Works fully offline and syncs when back online.
- **Compare**: "Where to buy" — for any list, the stores that make it cheapest
  (delivery fees and minimum orders included); an accepted plan splits the same list
  into store sections. Prices come from a shared catalogue (live cities, Karachi first)
  plus each user's own stores, products and prices. Every Compare feature is optional.
Live at https://spendless.ibexoft.com

## Tech Stack
- React 18 + TypeScript + Vite + Tailwind CSS
- Supabase (PostgreSQL + Auth + RLS)
- Lucide React icons, React Router 7
- `@dnd-kit/core` (drag an item to another aisle)
- `react-onesignal` (still-to-buy reminders; loads OneSignal's Web SDK from its CDN, lazily)

## Commands
- `npm run dev` — start dev server
- `npm run build` — typecheck + production build (output: `dist/`)
- `npm run typecheck` — TypeScript check only, app + `vite.config.ts` + `scripts/import`, `scripts/seed` (`vite build` alone doesn't type-check)
- `npm run lint` — ESLint, incl. `public/share-target-sw.js` (no test framework; manual testing only)
- `npm run generate:icons` — regenerate PWA/favicon icons
- `node scripts/check-contrast.mjs` — WCAG contrast check for the colour tokens (run after editing them)
- `node scripts/check-migrations.mjs` — fails if a migration touches anything outside the `spendless` schema
  (only exception: `spendless-…` policies on `storage.objects`)
- `SUPABASE_DB_URL=… scripts/db-migrate.sh [--dry-run] <dir>` — apply migrations (CI does this on deploy)
- `SUPABASE_DB_URL=… node --experimental-strip-types scripts/seed/promote-store.ts --store-id <id> --chain <name> [--apply]`
  — make a private store public (normally run from the manual *Catalog jobs* workflow; dry run without `--apply`)
- `SUPABASE_DB_URL=… node --experimental-strip-types scripts/seed/add-branches.ts [--file scripts/seed/branches/karachi.json] [--apply]`
  — add/update a city's public in-store branches from the reviewed list (*Catalog jobs*, job `add-branches`; dry run without `--apply`)
- `SUPABASE_DB_URL=… node --experimental-strip-types scripts/seed/promote-suggestions.ts [--min-people N] [--apply]`
  — suggested shops become shared (nightly *Shared shops* workflow; without `--apply` it runs and rolls back)
- `SUPABASE_DB_URL=… node --experimental-strip-types scripts/seed/close-branch.ts --store-id <id> [--apply]`
  — undo a shared shop: close it, give people their own shop back (*Catalog jobs*, job `close-branch`)
- `SUPABASE_DB_URL=… node --experimental-strip-types scripts/seed/merge-products.ts --auto [--min-people N] | --list | --pairs "<from>><into> …" | --undo <id> [--apply]`
  — duplicate products fix themselves, no one reviews: `--auto` (nightly, after the *Price import*) undoes automatic
  merges later evidence contradicts, then merges what the rules are sure of and retires junk names; optional tools:
  the list of what the rules leave alone, merging picked pairs (*Catalog jobs*, job `merge-products`), undo one
  (job `unmerge-product`); merges/undo roll back without `--apply`
- `SUPABASE_DB_URL=… ONESIGNAL_REST_API_KEY=… VITE_ONESIGNAL_APP_ID=… node --experimental-strip-types scripts/push/reminders.ts [--send]`
  — still-to-buy reminders (hourly *Push reminders* workflow; without `--send` it counts who's due and rolls back,
  and needs only `SUPABASE_DB_URL`)
- `SUPABASE_DB_URL=… node --experimental-strip-types scripts/seed/reporter-trust.ts [--apply]`
  — how much each person's prices count (nightly *Reporter trust* workflow; without `--apply` it runs and rolls back)
- `node --experimental-strip-types scripts/import/run.ts --dry-run [--source <id>|all] [--max-pages N]` — daily store
  price import, fetch + parse only (needs `NODE_USE_ENV_PROXY=1` behind a proxy). Without `--dry-run` it needs
  `SUPABASE_DB_URL` and writes; normally run by the *Price import* workflow

## Environment Variables (`.env`)
```
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_GA_MEASUREMENT_ID=   # optional
VITE_GA_ENABLE_IN_DEV=false
VITE_ONESIGNAL_APP_ID=    # optional (public): still-to-buy reminders; empty = no push
```

## Architecture

### State Management
Context-based (no Redux). Providers in `src/contexts/`:
- `AuthContext` — session, login/logout; caches the last identity so the app opens offline
- `ListsContext` — Lists section: lists/items, quick add, suggestions, sync status (offline-first);
  `applyPlan` / `clearPlan` / `setItemPlan` (one item's store, or out of the plan)
- `CompareContext` — the catalogue for the user's city (regions, stores, products,
  current prices with the user's own newer reports overlaid; merged and retired products
  are kept but hidden, `productById` / `canonicalId` read a merged id as the product it
  became, and the refresh loads the products merges lead to), "my stores", usuals
  (`item_preferences`); `consideredStores` (what Where to buy and "your
  stores" prices use: the picks, else `defaultStoreIds` = active stores minus shared
  in-store branches, i.e. online stores + the user's own; a branch counts once picked,
  or once the user's own shop moved into it);
  `planFor(items)` (resolve + optimize), writes
  (own stores/products, price reports; `reportPrice` returns `pending` for a held price
  (`held` on the user's own copy) and `flagged` for a "wrong price" report that made the
  price disputed), the one-time Compare cart → list conversion.
  Receipt saves: `reportPrices` (one `spendless.save_receipt` call per receipt — new
  private products for its medicines and all its prices in one transaction, all or
  nothing; maps the daily limit / a refused row / offline to a reason), `retractReports`
  (receipt Undo, or removing a price from Your contributions), `pricesAtStore`,
  `ownReportsAt` ("Already added"), `ownReports` (this device's last 30 days).
  Price checks: `checkPrices(rows, from)` (`confirm` / `trip` reports in one statement via
  `api.insertReports`; offline, or when the request never reached the server, kept in
  `spendless-price-queue:<uid>` (`src/lib/compare/priceQueue.ts`) and sent on `online` /
  load; returns saved, held and queued counts).
  Shared shops: `suggestions` (`branch_suggestions`, in the snapshot), `suggestionFor`,
  `movedTo(storeId)` (a shop that became shared → the shared one), `suggestBranch`
  (sets the shop's city first when it has none; maps refusals to a reason),
  `withdrawSuggestion`. A closed store (a moved private copy) shows no prices.
  Duplicate products: `reportDuplicate(kind, productId, otherId)` (`same` / `not_same`
  into `duplicate_reports`; maps refusals to `already` / `limit` / `gone` / `offline`),
  `withdrawDuplicate(id)`.
  Cached per user in IndexedDB (`src/lib/compare/cache.ts`) so plans work offline
- `AppContext` — navigation stack, section, screen enum, app-level sheets
  (`currency`, `region`, `help` + topic, `pro` + interval), sign-out
- `OnboardingContext` — Where to buy walkthrough (`ONBOARDING_VERSION`, opened from
  `PlanScreen`) + contextual tips (`useHint`)
- `SettingsContext` — currency, `regionId` (null = not chosen, `'other'` = a city
  without shared prices), `features` (`whereToBuy` = **Compare prices**, the main switch:
  Where to buy and the Compare tab; `askPrices`, `receipts` count only while it's on —
  read them through `useFeatures()`; Profile → Compare prices), `groupListsByAisle`
  (Lists: aisle groups vs order added; switch in the list options sheet), `setupDone`
  (false only on a device with no saved settings: the first run shows). Persisted to
  localStorage, read on first render. `location` is legacy (mapped to `regionId` once)
- `ThemeContext` — light-only
- `AnalyticsContext` — gtag wrappers

### Key Hooks
- `useBreakpoint()` — returns `{ compact, isTablet }` for responsive logic
- `useFmt()` — money in the user's currency (`formatPrice`: "Rs 2,800", cents only when
  non-zero); Compare uses `compare.fmt`, which prices in the city's currency
- `useHint(id, when)` — one-at-a-time contextual tips (copy in `src/lib/hints.ts`)

### Where to buy (Lists ↔ Compare)
- A list shows a **Where to buy** chip (hidden when the feature is off) → `PlanScreen`:
  Cheapest · One stop · Delivered · Fewer stops (missing or duplicate choices hidden),
  savings vs the best single store, "We picked these" (assumed products), per-store
  cards. *Use this plan* → `ListsContext.applyPlan` writes `plan_*` on each item and
  `recordPlan` stores the savings.
- Editing a plan before using it: tapping a line in a store card opens `PlanLineSheet`
  (`planStoreSheet.tsx`: the line's price at the plan's stores — "our pick" / "in this
  plan" / "adds a stop" — or *Anywhere*, plus *Change the product* → `ItemChoiceSheet`).
  `PlanScreen` keeps `moves` (item → store or `'anywhere'`, while the screen is open,
  across the option tabs) and shows every option through `optimizer.applyMoves`: only
  the moved lines change, delivery is redone, Anywhere lines leave the plan (not
  "not at these stores"). "Edited · N changes" with *Back to our pick*, a *Your pick* tag
  ("Rs 15 more than Naheed"), a toast with the new total, "Rs X more than our pick" in
  place of the savings line, "You'll buy anywhere", and a warning (never a block) on a
  store below its `minOrder` (`describe.minOrderNote`). *Use this plan* applies the
  edited plan.
- With a plan applied the list gets a Stores/Aisles switch, store sections
  (`listCompare.tsx`, `groupByStore`), *Shop here* focus and an *Open* link for online
  stores (`storeLink()`, http(s) only). Each planned price has an age chip. Store
  headers count the items ticked there this trip ("3 of 4 done · ~Rs 990 left").
- One item at a time (`ListsContext.setItemPlan`): the item's details show "Buying at
  <store> · Change" → `PlanStoreSheet` (`planStoreSheet.tsx`, lazy): its price at each
  considered store, cheapest first (from `planFor([item])`), or *Anywhere* (out of the
  plan, the "Anywhere" section). Nothing else moves. Once something is ticked the
  `PlanBanner` reads "· K left" with a filled **Re-plan** (Where to buy plans only
  what's left; `applyPlan` touches only open items).
- Price checks while shopping (`features.askPrices`, Profile → *Ask for prices while I
  shop*): ticking a planned item shows "Was it Rs 210 at <store>?" under the tick toast
  (`PriceCheckToast` in `listCompare.tsx`; Yes = `confirm`, No → `PriceCheckSheet`,
  "What did you pay?" = `trip`). Its *Where you bought it* row (`StorePickerSheet`)
  defaults to the planned store; another store gets the price (the planned store only
  an out-of-stock report, and only when "<store> didn't have it" is on) and the item's
  plan moves there. The last tick at a store with 2+ unanswered items opens "Done at
  <store>" (`StoreDoneSheet`) instead; a row's *Change* offers *Wasn't there* and
  *Bought elsewhere* (no report). Both in `priceCheck.tsx` (lazy); which item to ask
  about and the messages in `priceCheckHelpers.ts`; answered items and *Not now* per
  list in `spendless-price-checks:<uid>` (`src/lib/compare/checkState.ts`, 12 hours).
- An item's product: pinned (`list_items.product_id`, "Just this time") → usual
  (`item_preferences`) → named in the text → assumed (last bought, else most carried).
  A merged product's id counts as the product it became (`resolve.ts` `aliases`).
  `ItemChoiceSheet` (`compareSheets.tsx`, "Which eggs?") changes it: one row per product
  with no prices or stores (`ProductRow` `plain`); the same product under slightly
  different names at several stores is one row (`resolve.ts` `sameProductKey`: brand
  however it's spelled (`productName.ts` `brandId`: "Day Fresh" = "Dayfresh"), type, total
  size, variant words minus noise like "Flv"/"Tetra" with "full fat" = "full cream"
  (`variantKey`)), and *Exactly this one* saves all its ids. *<Brand>, similar size*
  offers chips of the brands with a product around that size ("Brands you're happy
  with": Olper's, Dayfresh, Pakola): the usual keeps one product per extra brand in
  `product_ids` (`resolve.ts` `usualBrands`, `expand(…, brands)`), no new mode, so an
  older app reads it as the first brand only; the plan says "Olper's, Dayfresh or
  Pakola, about 1 L" (`describe.ts` `brandList`). With no
  products of the item's type it lists names holding every word of the item, minus
  products known to be another type ("eggs" never shows egg noodles).
- Help: `src/lib/help.ts` topics in a lazy `HelpSheet` (`app.openSheet('help', id)`);
  `WhatsNewSheet` once per existing user (`spendless-whatsnew:<uid>`).

### SpendLess Pro (Free / Pro, Paddle)
- **Free**: unlimited lists, offline, reminders, city prices, own stores and prices, the
  best single store for a list plus what a split would save, 3 receipts a month.
  **Pro** ($3.99 a month / $29.99 a year, `PRO_PRICE` in `src/lib/plan.ts`): full Where to
  buy plans (cheapest split, delivered, fewer stops), editing and re-planning them,
  unlimited receipts. Accounts made before sales opened have Pro free for 12 months.
  Never list a feature the app doesn't have.
- **Launch switch**: nothing is limited or sold until `billing_settings.sales_opened_at` is
  set (`source: 'open'`; steps in `docs/deployment.md`, "SpendLess Pro").
- `src/lib/plan.ts`: a module store (`usePlan()`: `pro`, `canBuy`, `receiptsLeft`, `loading`)
  over `rpc('my_plan')`, cached per account (`spendless-plan:<uid>`) for offline. An
  unreadable plan counts as Pro. The receipt limit is enforced by the database (`PT402` →
  `reportPrices` `free_limit`); what Free sees of a plan only on the device (`PlanScreen`,
  `ListsScreen.changeItemStore`), because plans are worked out there.
- `ProSheet.tsx` (lazy, `app.openSheet('pro')`): benefits, monthly/yearly, checkout, or the
  plan you have with Paddle's customer portal link. `ProCard.tsx`: what Free leaves out,
  in place. `ProNotice.tsx`: once per beta account when sales open. Profile → Your plan.
- Checkout: `src/lib/paddle.ts` loads Paddle.js on demand and opens the overlay with
  `customData.user_id`. Paddle's webhook → `netlify/edge-functions/paddle.ts`
  (`/api/paddle`, holds no secret, passes raw body + signature on) →
  `spendless.paddle_event`, which checks the signature. The app reads the plan until it's Pro.
  The plan is read again just before the checkout opens, and a finished payment
  (`spendless-paid:<uid>`, 24 h) keeps it closed until Pro comes on, so no one pays twice.
- Links (`src/lib/upgrade.ts`, read before render, kept 24 h through sign-in):
  `/?auth=signup` and `/get-pro?plan=yearly|monthly` (first run first, then the checkout;
  turns Compare prices on, also outside live cities). ibexoft.com links to exactly these.
  Google and the confirmation email return to `/get-pro` too (`upgradeReturnUrl`; it must be
  in Supabase's Redirect URLs), so the Android app can leave that path to the browser.
- **Google Play app** (`src/lib/playBuild.ts`, `isPlayBuild()`; package
  `com.ibexoft.spendless`, start URL `/?source=play`): consumption-only. No prices, upgrade
  buttons, `/pricing`, or links that can lead to a checkout (ibexoft.com, jawaid.dev, Paddle,
  `/refund`); support is an email there. Check it for every new outbound link or price. Links to
  our own pages open in the same window there (a new one starts without the session flag). The one
  ibexoft.com page allowed is the privacy policy with `view=app` (`privacyUrl()`): text only, no menu.
- **Android project**: `android/twa-manifest.json` (a TWA made by Bubblewrap, no Android code in
  the repo), built and checked by `.github/workflows/android.yml`; it opens only links to `/`,
  and takes shared receipts. `public/.well-known/assetlinks.json` names the keys allowed to open
  the site full screen. Keep its share target in step with `site.webmanifest`. See
  `android/README.md`.
- **Deleting an account**: `/delete-account` (`src/pages/DeleteAccount.tsx`; Profile → Account),
  required by Google Play; handled by hand (`docs/deployment.md`, "Account deletion requests").

### Receipts (Compare → Contribute → Add a receipt)
`ReceiptScreen` (lazy, screen `receipt`; off with `features.receipts`). Steps: start
(screenshots/images, a PDF, a camera photo on touch devices, or pasted text) → one-time
reader download sheet (the session's `consent` step, set by `flow.ts` when the reader is
needed and not on the device: pictures, or a scanned PDF; never when adding or retrying)
→ reading (progress, Cancel) → review → saved (Undo), plus problem cards (too old,
nothing found, couldn't open a picture, a PDF locked / damaged / too big / not
supported by this browser, reader didn't start, offline, couldn't save, daily limit,
feature off). The receipt in progress lives in a module store (`session.ts`, memory
only), so reading carries on when the user leaves the screen and Contribute shows
"Finish your receipt". Everything runs on the device:
- **Read** (`flow.ts`, `readFiles(files, source, { adding, consented })`): pasted text, a
  PDF, or images via `ocr.ts` — tesseract.js in a Web
  Worker, loaded only when needed and **self-hosted** (never a CDN): `vite.config.ts`
  copies the worker, the LSTM engines (`.js` + `.wasm`, plain/SIMD/relaxed-SIMD) and
  `eng.traineddata.gz` (4.0.0_best_int) from `node_modules` into
  `dist/ocr/<tesseract.js version>/` (dev serves the same list). Not precached
  (`globIgnores: ['ocr/**']`, ≈6 MB): a runtime `CacheFirst` cache (`spendless-ocr`)
  keeps it after the first use; `public/_headers` makes `/ocr/*` immutable.
  `VITE_OCR_PATH` / `VITE_OCR_BYTES` come from the config; `OCR_MB` is the size shown
  before the one-time download. `image.ts` uprights, resizes, greys and stretches the
  image (dark screenshots inverted); `layout.ts` joins the reader's split rows. Up to 6
  pictures of one order are read as one receipt ("Add another screenshot" appends). The
  image is never uploaded or kept (one shared to SpendLess waits in the share inbox until read).
- **PDFs** (`pdf.ts`): told apart by type, `.pdf` name or `%PDF-` bytes; ≤10 MB, first 6
  pages, a timeout. PDFs and any pictures picked or shared with them are read in order
  as one receipt, up to 6 pages and pictures in all; the review says how many more
  weren't read (`skipped` in the session), the same for more than 6 screenshots. The
  receipt ends at its total, so a file whose items all fall outside it looks like a
  separate receipt: the review says it wasn't added (`separate`); a second copy of the
  same order says nothing. pdf.js 6 (**legacy build**, so Chrome 125+ /
  Safari 18+; older browsers get "PDFs can't be read on this browser"), self-hosted like
  the reader in `dist/pdf/<version>-legacy/` (`pdf.min.js`, `pdf.worker.min.js` renamed
  from `.mjs`, `cmaps/`, `standard_fonts/`, `iccs/`, three `.wasm` decoders; no
  scripting sandbox), `VITE_PDF_PATH`, not precached, runtime cache `spendless-pdf`,
  `/pdf/*` immutable with a worker CSP in `public/_headers`. Loaded with a dynamic
  `import()` of that URL after `fetch`ing both files (a failed `import()` stays failed
  for the page; the fetch lets *Try again* work after being offline). Each page: its own
  text (`getTextContent` → `layout.linesFromPdf`, read in the orientation where the text
  stands upright) when it has enough real text, else drawn at ≈300 dpi (≤8 MP) and read
  by `ocr.ts` (`readImages` takes pictures or lazy page renderers, `image.enhance`).
  Hardening: `maxImageSize`, `verbosity: ERRORS`, `disableFontFace`, no XFA, `destroy()`
  on every exit; errors by name (`PasswordException`, `InvalidPDFException`).
- **Share to SpendLess**: `public/site.webmanifest` `share_target` (POST multipart to
  `/share-receipt`: images, PDFs, text) → `public/share-target-sw.js` (pulled into the
  generated `sw.js` by workbox `importScripts`; handles only a same-origin top-level
  navigation POST, not from another site's page; ≤6 files of jpeg/png/webp/pdf, size
  caps, text ≤20,000 chars) stores it in Cache Storage `spendless-share-inbox` (no file
  names; `meta.json` written last) and redirects 303 to `/?share=receipt` (any problem:
  `/?share=failed`; `public/_redirects` sends a POST that reaches Netlify there too).
  `src/lib/receipt/inbox.ts` (main bundle) peeks on every Shell start (sign-in drops the
  query), 30-minute TTL, `takeShared` / `clearShared`; `SharedReceiptSheet` (lazy, design
  board 11) asks "Read this receipt?" → `flow.readShared` (all the files as one receipt;
  text only when no files came, and the sheet says so) → `app.go('receipt')`, or
  *Not now*. `WhatsNewSheet` waits while a share is waiting; `?share=failed` shows a
  toast (and `UpdatePrompt` applies a waiting update). Sharing reloads the app, so an
  unsaved review is lost. Android only (installed app); iOS has no web share target.
- **Parse** (`parse.ts`, plain TS): items (name, quantity, price for one after the
  item's own discount), fees, discounts, totals; numbers are explained by arithmetic
  (qty × rate − discount = total) rather than layout templates. `addsUp` checks the items
  against the printed subtotal/total. `parseReceipt` picks the reader: rupee receipts stay in
  `parse.ts`; ones with $, £, € or decimal commas go to `western.ts` (US, UK, Europe: tax
  letters and barcodes around the price, "2 @ 1.50" / "0,456 kg x 1,59 EUR/kg" lines above or
  below an item, a weighed item's price saved for 1 lb or 1 kg, money off kept out of the
  items, sums checked to the cent); with no sign, whichever explains it. `dates.ts` finds the purchase date (day-first
  unless an FBR/receipt number, or a US state and ZIP, says otherwise; ambiguous dates are flagged; >90 days
  can't be saved). `stores.ts` guesses the chain, online vs in-store, pharmacy, area;
  `receiptHelpers.storeForGuess` picks the store only when exactly one fits (same kind —
  an in-store receipt never goes to the online store; with several branches, the printed
  area decides), else the one last used for that chain (`memory.ts`), else the store
  picker opens (`storePicker.tsx`, filtered to the chain).
- **Match** (`match.ts`): IDF word overlap, brand, size, type, price at that store.
  Picked on its own only from the store's own products, when every telling word matches
  both ways (packaging words aside), same size, near the store's price, and well ahead
  of the next; otherwise up to three suggestions. Tuned so wrong automatic picks stay
  ~0 (harness numbers in the PR).
- **Review** (`review.ts` + `receiptHelpers.useReview`): Ready / Check this / Which
  product is this? / Medicines · only for you / Already added (the user's own report for
  that product, store and day) / Not products (fees, discounts, payment, lines marked so).
  Medicines (`medicine.ts`: PHARMACY section, medicine code, strength like "500mg";
  weaker signals only when the line doesn't match a shared product) are saved as the
  user's own private products, so their prices stay private (`current_prices` needs both
  store and product visible). Edits (product, price, quantity, tick, not a product) are
  kept per line in the session.
- **Remember** (`memory.ts`, IndexedDB `spendless-receipts-<uid>`, this device only):
  the product (or "not a product") the user chose per line per chain, and the last store
  per chain. Deleted on sign-out.
- **Save** (`receiptHelpers.saveReceipt`): `CompareContext.reportPrices` →
  `api.saveReceipt` → `rpc('save_receipt')`, the SQL function
  `spendless.save_receipt` (migration `20261007120000`, SECURITY INVOKER, so RLS and
  the report trigger apply). In one transaction it makes a private product for each
  medicine without one, reusing the user's own product with the same name (spaces and
  case ignored, `api.productKey`), then inserts every price (`source 'receipt'`, one
  row per product, `observed_at` = local noon of the receipt date, or now). The daily
  limit or a refused row rolls everything back, new products included. The review shows
  a medicine the user saved before as their product. Then the choices are remembered.
  Analytics are counts only (`receipt_read`, `receipt_failed`, `receipt_saved`,
  `receipt_undone`, `receipt_shared`).

### Shared shops (Compare → Stores → a shop of your own → Share this shop)
`suggestSheet.tsx`: `SuggestShopSheet` (shop or chain name — quick picks for chains with
shared shops here and the receipt `CHAINS` minus online-only ones — and its area, from
`src/lib/compare/areas.ts`: a city's areas with the other ways people write them,
`placeKey` = the database's `spendless.place_key`, `placeProblem` = its name checks; a
chain's shared shops are listed first with "That's my shop", which moves the user's shop
into it), `ShareShopRow` in the shop's sheet (Share this shop / Suggested · Withdraw /
Not shared), the *Suggested* tag on Stores, *Share this shop* on the receipt's "just for
you" banner, and `SharedShopNotice` ("Your shop is now shared", once per suggestion,
`spendless-shared-shop:<uid>`, on Prices and Stores). Copy never names how many people
are needed ("enough people": the number is the repo variable
`SHARED_BRANCHES_MIN_PEOPLE`). Nightly, `scripts/seed/promote-suggestions.ts` +
`promote-suggestions.sql` (one transaction, an advisory lock, rolled back unless
`--apply`) groups waiting suggestions by city + chain key + area key: an existing shared
shop → moved into it; a closed one → declined; enough qualifying people (account and shop
≥7 days old, prices for ≥3 products there in 60 days; a suggestion ≥1 day old to move) →
a new shared shop `<chain> · <area>` (≤5 a run). Moving copies each person's latest
accepted prices as new `price_reports` rows (their `user_id`, `created_at` ≥25 h back,
fixed ids, >40% off → `pending`), swaps My stores where the shop was picked, re-points
planned list items, closes the private copy. `close-branch.ts` undoes a shop. Rules in
`docs/compare-data.md`.

### Offline (Lists)
- `src/lib/offline/db.ts` — IndexedDB (`idb`) per user: `lists`, `items`, `outbox`, `meta`
- `src/lib/offline/sync.ts` — every change is a full-row upsert queued in `outbox`;
  `flush()` pushes (lists before items), `pull()` fetches rows with `updated_at` >
  cursor. Last write wins; rows with unsent local edits are never overwritten.
- Ids are generated on the device; deletes are soft (`deleted_at`).
- Service worker (vite-plugin-pwa) precaches the app shell and caches Google Fonts
  (and, after first use, the receipt reader under `/ocr/` and the PDF reader under
  `/pdf/`). It also imports `public/share-target-sw.js` (Share to SpendLess, see Receipts).
  OneSignal's push worker is a separate registration under `/onesignal/` (see reminders).

### App updates (new deploys)
- `registerType: 'prompt'` in `vite.config.ts`: a new deploy's service worker installs
  and **waits**. `src/components/shell/UpdatePrompt.tsx` (mounted in `src/main.tsx`, so
  every route) registers it via `virtual:pwa-register/react`, checks for a new
  `sw.js` hourly, on return to the app and on reconnect, and shows a top toast
  "A new version is ready · Update". Tapping it activates the new worker and reloads.
  Coming back after ≥30 min in the background with an update waiting applies it
  automatically — unless a receipt is being read or reviewed, or waits for the reader
  download (`isReviewOpen()` in `src/lib/receipt/session.ts`; it lives only in memory).
  Opened with `?share=failed` (a share the old worker missed), a waiting update is
  applied at once. A cold start always gets the newest build.
- Cache invalidation: Workbox precache entries are revisioned per build and old ones
  are removed when the new worker activates. `public/_headers` makes Netlify serve
  `/`, `/index.html`, `/sw.js` and `/site.webmanifest` as `no-cache` and the hashed
  `/assets/*` as immutable. `src/main.tsx` reloads once on `vite:preloadError` (a tab
  on an old build asking for a chunk the new deploy removed).
- Lists data survives the reload (IndexedDB + outbox), and so does the Compare
  catalogue snapshot (IndexedDB); the navigation stack starts fresh.
- Offline, Compare reads the saved snapshot (Where to buy and prices work, with an
  offline note); adding stores, products and prices needs a connection.

### Installing the app (PWA)
- `src/lib/install.ts` (imported first thing in `src/main.tsx`) keeps the browser's
  `beforeinstallprompt` event, tracks `appinstalled`, detects standalone mode and the
  platform, and exposes `useInstall()` / `promptInstall()`. It's a module store, not a
  context, so it works signed out too. `spendless:installed` in localStorage remembers
  an install and is cleared when the browser offers to install again (= uninstalled).
- `src/components/shell/Install.tsx`: `InstallSheet` (one-tap install on Chromium, else
  steps for iOS / Mac Safari / Android / desktop / other), plus the entry points:
  - `InstallButton` — sign-in screen (signed out).
  - `InstallBanner` — top of the Shell; only when installing is a tap away (Chromium
    offer or iOS) and not installed (`bannerVisible()`); "Not now" or closing the
    steps snoozes it 14 days (`bannerSnoozed` in the store).
  - `InstallSidebarCta` — "Get the app" card above the profile button in the
    desktop sidebar (icon button on the tablet sidebar); always there until installed.
    On windows ≤860px tall it shrinks to a one-row "Install the app" button.
  - `InstallPill` — small "Get app" pill in the mobile Lists header; steps aside
    while the banner is showing.
  - Profile → **App** → *Install the app* / *Install the app again*.
- Each one opens the browser's dialog when it can, else the sheet. Everything is
  hidden inside the installed app.

### Still-to-buy reminders (push, OneSignal — ported from DailyWins)
- One push when items have waited on someone's lists 2+ days, only 10:00–20:00 in their
  time zone, then nothing until their list changes and never within 2 days of the last:
  "You still have N things to buy. Shopping today?" (a count across all their lists, plus
  "on 2 lists" when they're spread over several; never item or list names).
  Tapping it opens the app.
- `src/lib/onesignal.ts`: the Web SDK wrapper (`react-onesignal`, imported lazily; 10 s init
  timeout, a late SDK still adopted; `PushState` = unsupported / blocked (content blocker) /
  default / denied / granted-off / granted-on; `isIosNeedsInstall`; `enablePush` /
  `disablePush` / `resubscribeIfPermitted`; `loginPushAlias` / `logoutPush` /
  `clearPushAliasIfStale` / `dropOtherAlias`, with the alias this browser is logged in as
  kept in `spendless-push-aliased`; logins and logouts run one at a time, in the order
  asked, so a late SDK can't finish a logout after the next login). Its worker is
  `public/onesignal/OneSignalSDKWorker.js`, scope `/onesignal/` (never meets our `sw.js`:
  `globIgnores` + `navigateFallbackDenylist` in `vite.config.ts`, headers in `public/_headers`).
- `src/lib/push.ts`: a module store (`usePush()`) — the account's `push_settings` row
  (`enabled`, account-wide) + this device's `PushState`. `startPush()` (AppContext, per
  account: a device that already allows notifications logs in to OneSignal as the
  account's `push_alias` and subscribes by itself; an alias another account left on this
  browser, e.g. after another tab switched the session, is logged out first), `setReminders(on)` (on: browser
  permission → opt in → `enabled: true` + this device's time zone; off: this device opts
  out and the account stops; returns the push state or `failed`), `stopPush()` (sign-out).
  OneSignal logs in with the opaque `push_alias`, never the user id (the Web SDK has no
  identity verification).
- UI (`pushParts.tsx`, `pushHelpers.ts`): Profile → Preferences → **Notifications**
  (`NotificationsSheet`: the switch, "On for this device" / "On for your other devices",
  denied / blocked / unsupported wording, the iPhone Home Screen steps via
  `InstallSteps`), and one card on Lists (`PushPrompt` via `usePushPrompt`: only where the
  browser can still be asked, once something on the list is a day old; *Not now* = 14
  days, × = never, `spendless-push-prompt:<uid>`). Events `push_enabled {from}`,
  `push_disabled`, `push_prompt_dismissed {how}` (counts only).
- Sender: `scripts/push/reminders.ts` + `claim.sql` (who's due; claims a
  `notification_log` row each, committed before sending) + `record.sql` (sent / failed /
  released / unknown-kept; 90-day sweep), hourly by `.github/workflows/push-reminders.yml`.

### Navigation
Stack-based within `AppContext`. Screen enum values: `lists`, `plan` (Where to buy,
`{ listId }`), `prices`, `search`, `detail`, `stores`, `contribute`, `mproducts`,
`receipt` (Add a receipt, highlighted as Contribute), `contributions` (Your
contributions, highlighted as Contribute), `profile`.
Sections (`app.section` / `app.openSection`): `lists` (default; includes `plan`),
`compare` (opens `prices`), `profile`.
- Mobile (<768px): bottom tab bar **Lists · Compare · Profile** (Compare only while
  Compare prices is on; the sidebar's Compare items too); Compare has a
  Prices · Stores · Contribute segmented control (Contribute → Your products, Add a receipt)
- Tablet (768–1099px): collapsed sidebar
- Desktop (≥1100px): full sidebar (your lists on top, then Compare: Prices, Stores,
  Contribute); Compare screens get a top bar with search and the city
- **Back** (`src/lib/backStack.ts`): the phone's back button, the browser's back and,
  in the installed iPhone/iPad app, a swipe from the left edge (`EdgeBack.tsx`, a
  bubble that follows the finger) close the last thing opened, one step at a time:
  an open sheet (every `Sheet`, and the walkthrough) → the screen opened last → a tab
  root other than Lists → Lists; on Lists with nothing open, back leaves the app. Each
  is a *layer* with one history entry (`sl` = its depth, next to React Router's state;
  the URL never changes): `app.go` and opening a sheet add one, `app.tab` /
  `openSection` reset them (one for a root other than Lists), and history is brought
  in line with the layers in a microtask. Back calls a sheet's `onClose`, so sheets
  that ask before throwing away typed answers ask then too (one still open afterwards
  takes a new entry). `app.back()` (in-screen back buttons) closes the top layer the
  same way. Bottom sheets also close when pulled down by the handle or title (96 px,
  or a flick). `Shell` keeps each stack depth's scroll position and restores it on back;
  a new tab root (`app.rootId` changes) clears them. Entries also carry `slid`, an id
  per visit: one left by an earlier visit (the app was left by a full page load) lies
  below this visit's own entry, so back skips past it and leaves the app.
- Sidebar nav scrolls (scrollbar hidden) above the pinned install card + profile;
  `useNavOverflow` in `Shell.tsx` shows edge fades and a "More ⌄" button when items are hidden
- Code splitting: `Shell.tsx` lazy-loads every screen except Lists (Suspense skeleton)
  and the region/help sheets; `ListsScreen` lazy-loads the item choice sheet;
  `src/pages/lazy.ts` lazy-loads the legal/pricing pages and `/bot` (what SpendLessBot is). The service worker
  precaches all chunks, so lazy screens still open offline.

## Database (Supabase — schema `spendless`, all tables have RLS, data is per-user)

### Own schema — the Supabase project is shared with other apps
SpendLess lives in the Supabase project "Universal Project for Apps", which other
apps also use (their tables, e.g. `accounts`, `goals`, `profiles`, `transactions`,
are in `public`). SpendLess data must never mix with theirs:
- **Every SpendLess database object lives in the `spendless` schema** — tables,
  functions, triggers, views. Migrations schema-qualify everything
  (`spendless.products`, `CREATE SCHEMA IF NOT EXISTS spendless`); never rely on the
  default `public`.
- **Never create, alter or drop anything in `public` or another app's schema**, and
  never touch other apps' tables or functions (`accounts`, `goals`, `profiles`,
  `transactions`, `public.handle_new_user`, `public.update_updated_at_column`).
  The only exception is the temporary rollout views from
  `20261003000000_spendless_schema.sql`, removed by
  `supabase/post-deploy/20261003000200_*`.
- The client is pinned to the schema in `src/lib/supabaseClient.ts`
  (`createClient(url, key, { db: { schema: DB_SCHEMA } })`, `DB_SCHEMA = 'spendless'`);
  don't create other clients without it.
- New tables need grants in their migration (`GRANT ALL ON spendless.<t> TO anon,
  authenticated, service_role`) plus RLS. Exception: system tables only scripts use
  (`store_listings`, `import_runs`, `reporter_trust`, `product_merges`, `notification_log`, `billing_settings`, `subscriptions`, `brevo_sync`, `brevo_signups`) have RLS on, **no policies**, and are revoked
  from `anon`/`authenticated` (granted to `service_role` only). `spendless` must stay listed in Dashboard →
  Project Settings → Integrations → **Data API** → *Exposed schemas* (the pipeline
  adds it automatically), or the API can't see it.
- `auth.users` is shared by all apps in the project (that can't be split without a
  separate project). Keep app data in `spendless` tables, not in other apps' tables.
- Storage buckets are project-wide, so SpendLess's are named `spendless-…`
  (`spendless-avatars`, `spendless-product-images`; names live in
  `src/lib/storage.ts`), and so are their policies on `storage.objects`
  (`"spendless-avatars: owner insert"`). Both are public (files are read by URL);
  users may only write, list and delete inside their own `<user id>/` folder.
  Creating them is a migration (`INSERT INTO storage.buckets`); deleting one needs
  `SET LOCAL storage.allow_delete_query = 'true'` and an empty bucket.
- Schema changes ship **only through the deploy pipeline** (merge to `main`): add a
  migration file, never change the live database by hand. Before writing one, check
  what's live (Supabase MCP `list_tables`, read-only SQL). Applying anything to the
  shared project outside the pipeline needs the user's explicit OK.
- Migration files: `<YYYYMMDDHHMMSS>_<name>.sql`, never edited once deployed.
  `supabase/migrations/` = additive, runs before the new app goes live;
  `supabase/post-deploy/` = destructive cleanup the old app still needed, runs after.
  Tracked in `spendless.schema_migrations` by `scripts/db-migrate.sh` (not
  `supabase db push` — the shared project's history includes other apps).

| Table (`spendless.*`) | Key Columns |
|-------|------------|
| `products`, `stores` | legacy per-user catalogue (prices in a `products.prices` jsonb column); copied into the catalogue, no longer read by the app |
| `shopping_lists` | legacy: the old Compare cart, read once to turn it into a list ("From Compare cart") |
| `lists` | id (device-generated), user_id, name, sort_order, updated_at (server-set), deleted_at |
| `list_items` | id, list_id, user_id, name, quantity?, unit?, note?, category?, done, done_at, cleared_at, product_id? (→ `catalog_products`, the pinned product), plan_store_id?, plan_product_id?, plan_price?, updated_at (server-set), deleted_at |
| `regions` | id (slug, e.g. `karachi`), name, country_code, currency, status (`live` \| `gathering`) |
| `catalog_stores` | id, **owner_id** (NULL = public, else private), region_id, chain, name, kind (`physical`\|`online`), address, phone, city, lat/lng, delivery_rule (+`minOrder`), website, status. Public `physical` = a shared in-store shop (`<chain> · <area>`, no delivery): a chain's branch from `scripts/seed/branches/` (same chain as its online store), or a shop people shared (independent ones too) |
| `catalog_products` | id, **owner_id**, name, brand, variant, item_type, category, size_value + size_unit (`g`\|`ml`\|`pc`, one unit), pack_count, unit_label, gtin, image_url, status (`active` \| `merged` = a duplicate, `merged_into` the product it became \| `retired` = hidden: junk, e.g. "#N/A", or tobacco/nicotine, which Google Play doesn't allow), merged_into, match_key (importer: same product across stores; `''` = not confident) |
| `price_reports` | **append-only** for users: user_id (NULL = system import/feed), store_id, product_id, price (one pack), is_available, observed_at, source, status (`accepted`\|`pending`\|`rejected`). The importer moves its own latest `import` report's `observed_at` forward while a price is unchanged |
| `current_prices` | (store_id, product_id) → weighted-median price, observed_at, n_reports, confidence, disputed (2+ people sent "wrong price" since its newest counted report: Where to buy leaves it out) — written only by the `refresh_current_prices` trigger, which also accepts a `pending` report once someone else reports within 10% of it (±14 days) and multiplies people's report weights by `reporter_trust`; a price with no counted reports left stays as a tombstone (`n_reports = 0`) so delta syncs drop it |
| *function* `my_contributions` | `spendless.my_contributions(p_month_start)` → jsonb: the user's report counts (total, month, shops; shared / held / private / out_of_stock / disputes / other add up to total; a merge's copies not counted); SECURITY INVOKER (RLS keeps it to their own), EXECUTE for `authenticated` only |
| *function* `canonical_product` | `spendless.canonical_product(id)`: the product an id stands for now (follows `merged_into`). BEFORE triggers on `list_items`, `item_preferences` and people's `price_reports` use it, so an old id (offline list, queued price check, old app) lands on the product it became |
| `product_merges` | merge script only (clients can't read): from_id → into_id, rule (`same-name` \| `import` \| `same-key` \| `near-name` \| `reported`, nightly; `approved`, the owner's optional pick), moved (what moved, for undo), undone_at (= keep that pair apart, for the rules and the importer), undo_reason (`store-lists-both` \| `prices-apart` \| `people` \| `owner`). `price_reports.copy_of` marks a merge's copy of a report |
| `duplicate_reports` | id, user_id (default `auth.uid()`, the trigger forces it), kind (`same`: two active shared products are one \| `not_same`: a shared product merged into `other_id` isn't it), product_id, other_id, created_at, withdrawn_at (Undo marks it; rows are never deleted). One live report per person per pair and kind (either way round); ≤30 submissions a day, withdrawn ones included (trigger), so withdraw-and-resubmit can't get around the cap; own rows only: read, insert (kind + pair, column grants), set `withdrawn_at` once (no un-withdraw, no delete). No moderator: the nightly job counts only qualifying people (`scripts/seed/duplicate-votes.sql`: account ≥7 days, confirmed, not banned; `reporter_trust` ≥ 1; accepted prices for ≥3 products in 60 days) by their newest report per pair, and the majority decides: merge = "same" ≥ `PRODUCT_MERGE_MIN_PEOPLE` and > "not the same"; undo the other way round. A pair people split can be joined again by "same" reports made since; other undos are for good |
| *function* `save_receipt` | `spendless.save_receipt(store, observed_at, currency, items jsonb)` — a receipt's new private products (reusing same-named ones) + its price reports in one transaction; SECURITY INVOKER, EXECUTE for `authenticated` only |
| `user_stores`, `item_preferences`, `plans` | "my stores", a user's usual product per list item name (`brand_size`: the brands of `ref_product_id` and every product in `product_ids`), applied plans (savings) |
| `invite_codes` | user_id (PK), code (8 characters from A–Z minus I/O + 2–9, set by `spendless.new_invite_code()`, never changes), display_name (what invites say they're from: plain, ≤30, no links/emails, at most 2 digits in any script via `spendless.digit_count` (every Unicode Nd range, mirrored by `\p{Nd}` in `cleanInviteName`), so no phone number), created_at, updated_at. Owner only; clients insert `display_name` and update it, nothing else (column grants) |
| `referrals` | user_id (PK = who joined, once ever), code (→ `invite_codes`), created_at. The person who joined inserts their own row (never their own code, and only from an account under 7 days old: `spendless.my_account_is_new()` in the insert policy); the inviter can read `code` and `created_at` for their code only (column grants), so the app shows a count, never who |
| *function* `invite_from` | `spendless.invite_from(code)` → the display name for one exact code, for the sign-up page while signed out. SECURITY DEFINER (pinned `search_path`, checks the code's format, returns only the name), because a policy letting `anon` read `invite_codes` would let anyone list every code and name; EXECUTE for `anon`/`authenticated` |
| *function* `my_account_is_new` | `spendless.my_account_is_new()` → whether the caller's own account is under 7 days old (`auth.users.created_at`, which clients can't read). SECURITY DEFINER, no argument, answers only for `auth.uid()`; used by the `referrals` insert policy; EXECUTE for `authenticated` only |
| `billing_settings` | one row, the owner's (clients can't read): sales_opened_at (null = not on sale), environment, client_token, price_monthly, price_yearly, portal_url. A CHECK stops sales opening half set up |
| `subscriptions` | paddle_subscription_id (PK), user_id, status, billing_interval, current_period_end, cancel_at, occurred_at. Clients can't read it; written only by `paddle_event` |
| *function* `my_plan` | `spendless.my_plan()` → jsonb: the caller's plan, receipts used this month (UTC), and the public checkout values once sales are open. SECURITY DEFINER, only for `auth.uid()`; EXECUTE for `authenticated`. Built on the internal `plan_of` and `receipts_this_month` (no client EXECUTE). The statement trigger `price_reports_receipt_limit` refuses Free's 4th receipt (`PT402`) |
| *function* `paddle_event` | `spendless.paddle_event(body, signature)`: checks Paddle's HMAC against the Vault secret `spendless_paddle_webhook_secret` (`PT401` / `PT503`), ignores other products' prices and older events, then upserts `subscriptions`. SECURITY DEFINER; EXECUTE for `anon` (the signature is the check) |
| `app_users` | user_id (PK), first_seen_at: who has opened SpendLess signed in (`src/lib/appUser.ts`), because sign-in accounts are shared with other apps. Own row only: read, insert (`user_id`, column grant) |
| `brevo_sync`, `brevo_signups` | the email list sync only (clients can't read): one row with the key's SHA-256 and `since`; one row per new account that is done (`added` \| `unsubscribed` \| `refused`) |
| *function* `brevo_signups` | `spendless.brevo_signups(key, done)`: called by ibexoft.com, which adds new accounts to the SpendLess list in Brevo (`docs/deployment.md`, "New accounts and Brevo"). Records who is done, returns up to 50 waiting accounts (id, email, name). SECURITY DEFINER; EXECUTE for `anon` (the key is the check) |
| `push_settings` | user_id (PK, default `auth.uid()`), push_alias (random uuid, unique: the id OneSignal knows the account by, never the user id), enabled (reminders on, account-wide), timezone (IANA; an unknown zone becomes UTC by trigger), created_at, updated_at. Own row only; clients insert and update `enabled` and `timezone`, nothing else (column grants), no delete |
| `notification_log` | sender only (clients can't read): one row per reminder — user_id, kind (`still_to_buy`), open_count, status (`claimed` → `sent` \| `failed`; never sent = deleted), onesignal_id, error, created_at, sent_at. Its newest row per person is what keeps reminders to one until the list changes; rows go after 90 days |
| `branch_suggestions` | id, user_id, store_id? (their own in-store shop; SET NULL), region_id, chain, area (plain names, `chain + area ≤ 77`), chain_key, area_key (trigger-set), status (`open` \| `promoted` \| `declined`), promoted_store_id?, decided_at, created_at. Users add (own open in-store shop in a live city, ≤10 waiting; the trigger sets user, city, keys, the shared chain spelling) and withdraw while open; no updates; the nightly job decides |
| *function* `place_key` | `spendless.place_key(text)`: how shop and area names compare ("DHA Phase VIII" = "dha ph 8"); whole keys only. Mirrored by `placeKey` in `src/lib/compare/areas.ts` |
| `store_listings`, `import_runs` | importer only (clients can't read): each store's product id → our product, last price, last checked, `included`, `moved_from` (the product a listing last left, for the nightly `import` merge); one row per store per run (counts, status). A store's listings with the exact same name share one product (priced by the in-stock one, the cheaper if both are) |
| `reporter_trust` | nightly job only (clients can't read): user_id, weight (0.5–1.2; no row = 1), compared, agreed — from how often a person's prices at shared stores agree with others' (`scripts/seed/reporter-trust.ts`) |

**Compare catalogue (v2)**: `catalog_*`, `price_reports` and `current_prices` replace the
per-user `products`/`stores` (their rows were copied in as private rows with the same
ids). Public rows are read-only for clients; users write only their own private rows and
their own price reports (rate-limited, outliers held as `pending`). Full model, price
consensus and anti-spam rules: `docs/compare-data.md`. Public Karachi prices also come
from a daily import of five online stores (Hydri paused; `scripts/import/`, `docs/data-sources.md`); its 26
in-store branches (Imtiaz, Spar, Diamond) come from the chains' own store lists and get prices from people; more shared shops come from people suggesting their own (nightly, `scripts/seed/promote-suggestions.ts`). Item types are a curated vocabulary
in `src/lib/compare/itemTypes.ts` (the column only checks the slug).

`delivery_rule` union: `none | free | flat { fee } | over { threshold, fee }` (catalogue
stores may add `minOrder`).

The legacy `products`, `stores` and `shopping_lists` tables are kept until a later
post-deploy migration drops them.

## Key Files

| Path | Purpose |
|------|---------|
| `src/types/index.ts` | Lists types (`GroceryList`, `ListItem`) and `DeliveryRule`; catalogue types are in `src/lib/compare/types.ts` |
| `src/lib/supabaseClient.ts` | Supabase client, pinned to the `spendless` schema |
| `src/lib/storage.ts` | Storage bucket names + `storagePathFromUrl()` |
| `src/lib/links.ts` | Outbound links with UTM tags: `supportUrl(placement)` → ibexoft.com/contact; `privacyUrl(placement)` → the Ibexoft privacy policy, which covers SpendLess (no policy page of our own; `/privacy` redirects there from `public/_redirects`). Tell the owner when a change to what SpendLess collects or shares needs that policy updated |
| `src/lib/compare/` | Compare v2 logic, plain TS shared with scripts: `itemTypes.ts` (item vocabulary), `productName.ts` (name → brand/type/variant/size; "50g+50g" = pack of 2; "Omega 3" / "Vitamin D3" aren't counts; a type's `minUnits` (eggs: 6) rules it out for a smaller size, e.g. "Egg Pudding 78g"; with a category hint a type word after the size is the flavour (no hint: read as before), and a chocolate/nut/jelly/honey word after a biscuit or cake word ("Prince Biscuit Chocolate") is the flavour, with any milk/fruit word naming it ("Milk Chocolate"); `typeConfident` is false for a one-word type outside the category hint, e.g. "Bisconni Cocomo Milk 24s Box" in a biscuit aisle, and such a type is never stored (importer, `keys.ts`, `promote-store.ts`) or filled in by `resolve.ts` `profileProduct`, whose hint is `categories.ts` `categoryId` of the product's category: exact names only, none for free text like "Groceries"), `units.ts` (unit prices, packs needed), `resolve.ts` (list item → products + priced options), `optimizer.ts` (1–4 store sets, delivery thresholds, min orders → cheapest / fewer stops / one stop / delivered + savings baseline; `applyMoves`: a plan with the person's own picks, only those lines moved), `describe.ts` (plan and price wording), `types.ts`; app-only: `api.ts` (Supabase reads/writes; `fetchPrices` asks for `STORE_CHUNK` stores per request), `cache.ts` (IndexedDB snapshot) |
| `src/contexts/CompareContext.tsx` | Compare state, sync, `planFor`, writes, receipt saves, cart conversion |
| `src/lib/receipt/` | Receipt import, plain TS: `text.ts` (lines, money), `dates.ts`, `parse.ts`, `western.ts` (US, UK and European receipts), `stores.ts`, `medicine.ts`, `abbrev.ts` (till shorthand), `match.ts`, `review.ts`, `layout.ts` (reader rows and PDF text runs → lines); app-only: `image.ts`, `ocr.ts` (self-hosted tesseract.js), `pdf.ts` (self-hosted pdf.js: a PDF's text, or its pages for the reader), `flow.ts` (read → parse → session; `readShared`), `session.ts` (the receipt in progress, memory only), `memory.ts` (remembered line choices + last store per chain, IndexedDB), `inbox.ts` (what was shared to SpendLess, main bundle) |
| `public/share-target-sw.js`, `src/components/shell/SharedReceiptSheet.tsx` | Share to SpendLess: the service-worker handler for the manifest's `share_target` (`POST /share-receipt` → Cache Storage inbox → `/?share=receipt`) and the "Read this receipt?" sheet |
| `src/components/screens/ReceiptScreen.tsx` | Add a receipt (+ `receiptParts.tsx`, `receiptSheets.tsx` for the reader download, paste, date, store, product and line sheets, `receiptHelpers.ts` for the review rows, store guess and save) |
| `src/components/screens/PlanScreen.tsx` | Where to buy for a list |
| `src/components/screens/PricesScreen.tsx`, `SearchScreen.tsx`, `DetailScreen.tsx` | Compare home (prices in the user's city: each product's cheapest price at any store and how many stores have it, `PriceRow` in `compareParts.tsx`; aisle chips with *All*), product search (same rows), product page (*Add to list* pins the product; *Wrong price?* on shared stores' prices; disputed prices listed last with a warning; your held price "Only you for now"; `sameProduct.tsx`: "Also sold as" (products merged into it, fetched on demand) with *Not the same?*, the user's own reports with *Undo*, and *Same as another product?* → `SameProductSheet` (similar shared products of the type and size, by name words, plus a search); copy never says how many people are needed) |
| `src/components/screens/StoresScreen.tsx`, `ContributeScreen.tsx`, `ManageScreens.tsx` | Stores (online, your own, branches grouped by chain with a search), add a price (and the Your contributions card and the Add a receipt entry), your own products |
| `src/components/screens/ContributionsScreen.tsx` (+ `contributionHelpers.ts`) | Your contributions: totals (`my_contributions`, `useContributionStats` also used by Contribute and Profile), recent prices by day and store with status chips, Show older, Remove (asks first); offline / failed: this device's last 30 days |
| `src/components/screens/priceCheck.tsx`, `priceCheckHelpers.ts`, `src/lib/compare/priceQueue.ts`, `checkState.ts` | Price checks while shopping: "What did you pay?" (where you bought it) and "Done at <store>" sheets; which item to ask about and the messages; answers kept offline; answered / *Not now* state |
| `src/components/screens/planStoreSheet.tsx` | "Where to buy <item>": one item to another store, or *Anywhere* — on a list with a plan (`PlanStoreSheet`) and on Where to buy before the plan is used (`PlanLineSheet`); both share `StoreChoice` |
| `src/components/screens/compareSheets.tsx`, `productSheet.tsx` | Item choice, city, My stores (`StoresSheet`: online, your shops, branches by chain), store form (a branch: address, phone, *Add to My stores*), add a price (*Another store…*), `WrongPriceSheet` (the right price / not sold any more / just wrong = a `dispute` report); product form |
| `src/components/screens/suggestSheet.tsx`, `src/lib/compare/areas.ts` | Share this shop (suggest a shop as a shared one), its row in the shop sheet, "Your shop is now shared"; a city's areas, `placeKey`, name checks |
| `scripts/seed/reporter-trust.ts` (+ `.sql`) | Nightly reporter trust (`.github/workflows/reporter-trust.yml`): each person's weight from how often their prices agree with others' (≥5 comparable prices, 90 days) |
| `scripts/seed/promote-suggestions.ts` (+ `.sql`), `scripts/seed/close-branch.ts` (+ `.sql`) | Nightly: suggested shops become shared and people's shops move in (`.github/workflows/shared-branches.yml`, variables `SHARED_BRANCHES_MIN_PEOPLE`, `SHARED_BRANCHES_PAUSED`); undo one shared shop (*Catalog jobs* → `close-branch`) |
| `src/components/screens/storePicker.tsx` | Shared store picker (`StorePickerSheet`: Online / In a shop, search over name, chain and address, branches grouped by chain), `ChainGroup`, `StoreSearch` — used by receipts, Add a price, My stores and the Stores screen |
| `src/lib/help.ts`, `src/components/shell/HelpSheet.tsx` | In-app help topics |
| `src/components/onboarding/` | Where to buy walkthrough (`steps.ts`), `WhatsNewSheet`, and `FirstRun` (lazy, shown by `Shell` while `!settings.setupDone`: a welcome — skipped for accounts older than a day — then the detected city with *Change* (`CityList` from `compareSheets.tsx`); finishing sets `regionId`, currency and `features`: all on in a live city, all off elsewhere; Lists-only devices without the city list leave `regionId` null) |
| `src/lib/invite.ts`, `src/components/screens/inviteSheet.tsx` | Invite a friend: `captureRef()` (in `src/main.tsx`: `/?ref=<code>` → `spendless-invite-ref` on the device for 30 days, taken out of the address bar), `inviterName()` ("Jawaid invited you" on `AuthScreen`, which then opens on *Create account*), `recordReferral()` (`AppContext`: once, for an account under 7 days old, retried online), `myInvite()` / `setInviteName()` / `joinedCount()`; `InviteSheet` (name with Edit, link with Copy, *Share invite* = `navigator.share` else copy, how many joined) from Profile → Share SpendLess and from the one dismissible card under a plan's savings (`spendless-invite-nudge:<uid>`) |
| `src/lib/onesignal.ts`, `src/lib/push.ts`, `src/components/screens/pushParts.tsx` (+ `pushHelpers.ts`), `public/onesignal/OneSignalSDKWorker.js` | Still-to-buy reminders: the OneSignal wrapper, the account setting + this device, the Notifications sheet and the Lists card, OneSignal's worker |
| `scripts/push/reminders.ts` (+ `claim.sql`, `record.sql`) | Hourly still-to-buy reminders (`.github/workflows/push-reminders.yml`, variable `PUSH_REMINDERS_PAUSED`) |
| `src/lib/appUser.ts` | Records once per account that it uses SpendLess (`app_users`), for the email list |
| `src/lib/geo.ts`, `netlify/edge-functions/geo.ts` | First-run city suggestion: `GET /api/geo` (Netlify Edge Function, `context.geo`, `no-store`, nothing kept) → `detectPlace()` (3 s; falls back to the time zone, `Asia/Karachi` → PK; never the device's location), `matchRegion()` (same country, city name ignoring case/accents/spaces) |
| `src/lib/plan.ts`, `paddle.ts`, `upgrade.ts`, `playBuild.ts`, `src/components/shell/ProSheet.tsx`, `ProCard.tsx`, `netlify/edge-functions/paddle.ts` | SpendLess Pro (see that section). `netlify/supabase-public.ts` is filled in by `scripts/write-edge-config.mjs` during the deploy |
| `src/components/InfoPage.tsx` | Frame of `/pricing`, `/refund`, `/terms` and `/delete-account` (`TERMS_DATE` in `src/lib/plan.ts` is their effective date) |
| `docs/compare-data.md` | Compare data model, price consensus, anti-spam, regions, data sources |
| `docs/roadmap.md` | Where the app is heading (global, simple, retention), the UX review of Oct 2026, the PRs planned from it and what's left for later — start here in a new chat |
| `docs/data-sources.md` | Each imported store: robots.txt, terms checked, method, branch, delivery source; stores not imported and why |
| `scripts/import/` | Daily price import: `run.ts` (CLI), `sources.ts` (stores, delivery rules, caps, `paused`), `adapters/` (Magento GraphQL, Hydri, Imtiaz menu, Blink product pages), `http.ts` (polite client: honest UA, robots.txt, 1 req/s, stop on a block; redirects followed by hand, each target checked for same site + robots.txt before it's requested), `robots.ts`, `aisles.ts` (what we leave out + aisle → category; pharmacy-typed products left out in any aisle, minus cosmetic look-alikes; mixed aisles decided per product name; `RULES_CHANGED_AT` re-reads listings newly included), `normalize.ts` (name → product + `match_key`; the aisle's categories (`decideAisle` `hints`: "Biscuits & Cakes" = bakery + snacks) are the type hint; `k2|` + brand id + type + variant key + size + pack + other numbers, the brand's most used spelling stored), `keys.ts` (re-keys public products no listing keys, e.g. Panda Mart's, before the stores run; fills a missing brand from the name, and a missing type only when it fits the product's category; keeps stored ones), `write.sql` (one transaction per store; re-checks each listing's product: key changed → re-match or re-key its own product in place (a blank key clears it; a pre-`k2` key is re-keyed in place even when shared), a move records `moved_from`, an undone merge's pair is never joined by key, price outside ⅓×–3× of other stores' → held apart, a pack clash — pouch/refill vs jar/bottle/tin in the names — never joins), `db.ts` |
| `src/pages/Bot.tsx` | `/bot`: what SpendLessBot does and how to opt out (its user agent links here) |
| `scripts/seed/promote-store.ts` | Make a private store + its products public (with consent); run via `.github/workflows/catalog-jobs.yml` |
| `scripts/seed/merge-products.ts` (+ `duplicates.ts`, `merge-candidates.sql`, `duplicate-votes.sql`, `unmerge-find.sql`, `merge-products.sql` the shared step, `merge-auto.sql`, `merge-pairs.sql`, `merge-list.sql`, `unmerge.sql`) | Duplicate public products fix themselves nightly (a step in `price-import.yml`, variables `PRODUCT_MERGES_PAUSED`, `PRODUCT_MERGE_MIN_PEOPLE`), no one reviews: undo first (`unmerge-find.sql`: a store lists both, prices drifted apart, people said not the same), then merge `same-name`, `import` (listings moved), `same-key` + same name words (`productName.ts` `nameWords`), `near-name` (a slip, `duplicates.ts`), `reported` (a majority of qualifying people, `duplicate-votes.sql`). Optional: the list and picked merges (`merge-products`) and undo (`unmerge-product`) in `catalog-jobs.yml`. A merge copies prices (`copy_of`), moves listings, list items and usuals, marks the old product `merged`; rules in `docs/compare-data.md` |
| `scripts/seed/add-branches.ts` (+ `add-branches-read.sql`, `add-branches-write.sql`, `branches/<city>.json`) | A city's public in-store branches from a reviewed list (fixed ids; validates, dry run, one transaction; never deletes or touches private/online stores); job `add-branches` in `catalog-jobs.yml` |
| `src/utils/currency.ts` | 50+ currencies, formatting, default currency from the browser locale |
| `src/lib/categories.ts` | 15 canonical categories (tuned for Pakistan market) |
| `src/lib/productArt.ts` | Line drawings that stand in for product photos (24×24 stroke paths, drawn for SpendLess): one per item type (`TYPE_ART` when types share one), one per aisle (`CATEGORY_ART`), else `basket`; `artForProduct` (its `itemType`, else a type read from the name when it fits the category, like `resolve.ts`) and `artForItem` (`matchItemType` on what was typed, trusted over the item's aisle when the text names only one type and the aisles are neighbours (`NEAR_AISLES`: "tissue" in Cleaning, "frozen peas"), never from a flavour phrase ("puff pastry")), both cached. Shown by `Thumb` (Compare) and `ItemArt` (`listParts.tsx`: list rows and the drag preview) |
| `src/components/shell/Shell.tsx` | Adaptive layout shell + screen routing (+ scroll kept per stack depth) |
| `src/lib/backStack.ts`, `src/components/shell/EdgeBack.tsx` | Back like an app: layers (sheets, screens, a tab root) ↔ history entries; the left-edge swipe in the installed iOS app |
| `src/components/shell/UpdatePrompt.tsx` | Service worker registration + "new version" prompt |
| `src/lib/install.ts`, `src/components/shell/Install.tsx` | "Install the app" state, sheet, button, banner, sidebar card and mobile pill |
| `public/_headers` | Netlify cache headers (no-cache HTML/SW/manifest/`share-target-sw.js`, immutable `/assets/*`, `/ocr/*` and `/pdf/*` (+ the pdf.js worker CSP), `/onesignal/*` revalidated with `Service-Worker-Allowed`) |
| `src/components/screens/ListsScreen.tsx` | Lists section (+ `listParts.tsx`, `listSheets.tsx` (item details: *How much* box with −/+ by `stepFor(unit)`, typed amounts via `parseQuantity`, both in `src/utils/quickAdd.ts`), `listHelpers.ts`, `listCompare.tsx` for the Where to buy chip, plan banner and store sections, `listDrag.tsx` + `listDragHooks.ts`: in the aisle view, hold an item (touch: 350 ms long press, so swipes still work; mouse: 6 px) and drop it on another aisle → `updateItem(category)`, which `categoryFor` then uses for that name; keyboard users have the Aisle chips) |
| `src/components/screens/compareHelpers.ts` `splitStoreName` | "Imtiaz · DHA Phase 6" → name + area on its own line (`StoreName`, store sections); names and notes wrap to two lines (`line-clamp-2`) rather than `truncate` |
| `src/contexts/ListsContext.tsx` | Lists state + offline sync wiring |
| `src/utils/quickAdd.ts` | Parses "2 milk", "milk x2", "atta 10 kg" |
| `src/lib/groceryDictionary.ts` | Item → aisle (English + romanized Urdu) |
| `supabase/migrations/`, `supabase/post-deploy/` | Schema history (pre-/post-deploy) |
| `.github/workflows/ci-cd.yml` | CI checks + production deploy pipeline |
| `scripts/db-migrate.sh` | Migration runner (tracks `spendless.schema_migrations`) |
| `docs/deployment.md` | Deployment runbook, setup, rollback |

## Conventions
- **Naming**: PascalCase components/types, camelCase hooks/utils, kebab-case CSS vars
- **Styling**: Tailwind utilities only; OKLCH design tokens via CSS vars (`--paper`, `--surface`, `--ink`, `--accent`); no CSS Modules
- **Responsive**: mobile-first; Tailwind breakpoints `md:` (768px), `lg:` (1024px)
- **Touch**: 48px min touch targets, 16px font on inputs (prevents iOS zoom)
- **Error handling**: try/catch with `console.error`; graceful fallbacks to empty arrays
- **Analytics**: always guard with `window.gtag` check before calling
- **Outbound links**: tag with `utm_source=spendless&utm_medium=referral`; the support
  link always comes from `supportUrl()` (`src/lib/links.ts`), never a hand-built URL or
  an email address (it gives support@ibexoft.com itself inside the Play app;
  deletion requests use `DELETE_ACCOUNT_EMAIL` there)

## Security
Always follow security best practices — in code, migrations, CI config and docs.
Security is never traded for convenience or speed; if a request would weaken it,
say so and propose a safe alternative.
- **Secrets**: never commit secrets, keys, tokens or DB URLs (`.env` is git-ignored;
  `.env.example` holds placeholders only). Only the Supabase **anon** key belongs in the
  client — never a `service_role` key or `SUPABASE_DB_URL`. CI secrets stay in the
  GitHub `production` environment; never echo them in logs.
- **Data access**: RLS is the security boundary, not the UI. Every new `spendless`
  table gets RLS enabled plus policies scoped to `auth.uid() = user_id` in the same
  migration; never disable RLS or add `USING (true)` policies on user data. Never trust
  a client-supplied `user_id` without a policy that enforces it.
- **Database functions**: avoid `SECURITY DEFINER`; if one is truly needed, pin
  `SET search_path` and keep it in `spendless` (the only ones are `invite_from`, `my_account_is_new`, and Pro's `plan_of`,
  `receipts_this_month`, `my_plan`, `price_reports_receipt_limit` and `paddle_event`, and `brevo_signups`, see the tables). Never build SQL from string
  concatenation — use the Supabase client's query builder or parameters.
- **Storage**: users may only write, list and delete inside their own `<user id>/`
  folder; keep policies that way. Validate file type and size before uploading.
- **Input & output**: treat all user input, URLs, imported data and synced rows as
  untrusted. Validate and length-limit on input; rely on React's escaping — no
  `dangerouslySetInnerHTML`, `eval`, `new Function` or unvalidated `href`/`src`
  (block `javascript:` URLs).
- **Auth**: use Supabase Auth only; never roll custom auth, store passwords, or put
  tokens in URLs. Keep sign-out clearing the cached identity, the user's offline
  lists (`AppContext.signOut` → `ListsContext.clearLocalData`, after a final sync), the
  cached catalogue (`CompareContext.clearLocalData`), recent searches, the receipt in
  progress (`resetReceipt`), anything shared and not yet read (`clearShared`), the
  remembered receipt lines (`deleteReceiptMemory`), the price checks kept on the
  device (queued answers and answered items, also in `CompareContext.clearLocalData`),
  a kept invite code (`clearRef`), the cached plan (`clearPlan`), a kept upgrade link
  (`clearUpgrade`) and, first, this browser's OneSignal login (`stopPush`;
  `App.tsx` runs `clearPushAliasIfStale` whenever no one is signed in, for sign-outs that
  skip `signOut`).
- **Privacy**: no PII or user content in analytics events, logs or error messages.
- **Dependencies**: add packages sparingly from reputable sources; keep the lockfile
  committed; check `npm audit` when adding or upgrading; no scripts from untrusted CDNs.
  Two exceptions. Paddle.js loads from `cdn.paddle.com` (Paddle requires it), only when
  someone opens the checkout and never in the Play app. OneSignal's Web SDK and its service worker load from
  `cdn.onesignal.com` (still-to-buy reminders; the owner's choice). They load only after
  sign-in and only on devices that turn reminders on or already allow them.
- **CI/CD**: least-privilege `permissions:` in workflows; pin actions to a version
  (third-party ones to a commit SHA); never run untrusted PR code with access to secrets.
- When reviewing or writing code, flag any security issue you spot (even outside the
  task) rather than silently leaving it.

## Deployment (CI/CD)
- `.github/workflows/ci-cd.yml`: PRs and pushes run checks (lint, contrast, migration
  guard, build). Pushes to `main` deploy: pre-deploy migrations → expose schema →
  build → Netlify → smoke test (version in the entry bundle; manifest `share_target`,
  `sw.js` importing the share handler, its and the PDF reader's headers, `assetlinks.json`, the
  `/share-receipt` fallback; OneSignal's worker served as JavaScript; `/api/geo` answering
  JSON and `/api/paddle` refusing unsigned events, warnings only) → post-deploy
  migrations → tag + GitHub Release. `netlify deploy` also ships the Edge Functions in
  `netlify/edge-functions/` (no `netlify.toml`; each declares its own `config.path`).
- `.github/workflows/android.yml`: the Google Play app (`.aab` + `.apk` artifact), on changes to
  `android/` or by hand; signs with the repository secrets `ANDROID_UPLOAD_KEYSTORE_BASE64` and
  `ANDROID_UPLOAD_KEYSTORE_PASSWORD`, else with a throwaway key (`-NOT-FOR-PLAY`).
- `.github/workflows/extension-publish.yml`: submits the browser extension (`extension/`) to the
  Chrome and Edge stores when a push to `main` raises `version` in `extension/public/manifest.json`
  (`scripts/publish-extension.mjs`; keys in the `extension-stores` environment); by hand, *check
  keys* or *publish*. See `extension/README.md`.
- `.github/workflows/catalog-jobs.yml`: manual data jobs on the shared catalogue, picked
  by the `job` input (`add-branches`: a city's in-store branches; `promote-store`: a
  private store to public; `close-branch`: undo a shared shop; `merge-products`
  (optional): the list of duplicates the nightly rules leave alone, or merge the
  `from>into` pairs given; `unmerge-product` (optional): undo a merge); dry run unless
  "apply" is ticked.
- `.github/workflows/shared-branches.yml`: nightly (02:43 Karachi) suggested shops →
  shared shops (`scripts/seed/promote-suggestions.ts`); manual runs roll back unless
  *apply*. Repo variables `SHARED_BRANCHES_MIN_PEOPLE` (people needed, 2–50) and
  `SHARED_BRANCHES_PAUSED` (exactly `true` = the nightly run is a dry run only), set in
  GitHub → Settings → Secrets and variables → Actions → *Variables* (details in
  `docs/deployment.md`).
- `.github/workflows/reporter-trust.yml`: nightly (02:53 Karachi) reporter trust
  (`scripts/seed/reporter-trust.ts`); manual runs roll back unless *apply*.
- `.github/workflows/push-reminders.yml`: hourly (minute 23) still-to-buy reminders
  (`scripts/push/reminders.ts`, secret `ONESIGNAL_REST_API_KEY`, variable
  `VITE_ONESIGNAL_APP_ID`); manual runs are dry runs unless *send*; repo variable
  `PUSH_REMINDERS_PAUSED` = exactly `true` makes the hourly runs dry runs.
- `.github/workflows/price-import.yml`: daily store price import (03:17 Karachi), also
  manual with *source* / *dry run* / *max pages*; then duplicate products fix themselves
  (`merge-products.ts --auto`, skipped on dry runs; repo variable `PRODUCT_MERGES_PAUSED`
  = exactly `true` makes it a dry run; `PRODUCT_MERGE_MIN_PEOPLE` = people needed, 2–50,
  default 3). Scheduled workflows stop after 60 days
  without repo activity — re-enable from the Actions tab.
- Versions are **CalVer `YYYY.M.N`** from git tags (`N` = release count within the
  month, not the day), injected as `VITE_APP_VERSION` / `VITE_APP_COMMIT`
  (`src/lib/version.ts`, shown in Profile and set on `<html data-app-version>` in
  `src/main.tsx`, which keeps it in the entry bundle the smoke test checks). Don't hand-edit versions
  or commit version bumps.
- Secrets/variables live in the GitHub `production` environment; runbook, setup and
  rollback in `docs/deployment.md`. Bolt is no longer used — don't add Bolt files.
- New services go in as steps of the `deploy` job (see `docs/deployment.md`).
- SPA routing on Netlify comes from `public/_redirects` (after the `/share-receipt` →
  `/?share=failed` fallback); keep it. Cache headers come
  from `public/_headers`; never give `sw.js` or `index.html` a long cache lifetime.

## Keep Docs in Sync
Docs are part of every change, not an afterthought:
- Any change to behaviour, features, setup, env vars, commands, scripts, database
  schema/migrations, project structure or UX updates the affected docs **in the
  same commit**: `README.md`, `CLAUDE.md`, `QUICK_START.md`, `TESTING_GUIDE.md`,
  `GA_TROUBLESHOOTING.md` and `docs/` (and any new doc you add).
- `CLAUDE.md` must always describe the code as it is now (architecture, key files,
  tables, conventions). `README.md` must always match what users and contributors see.
- Rewrite or delete docs that have gone stale rather than leaving them wrong.
- Before finishing a task, search the docs for anything that mentions what you changed
  (`grep -rn "<thing>" *.md docs/`) and fix every hit.

## Design & UX Standards
The bar is a modern, polished, top-tier app experience. Every UI change should look
and feel like it came from a strong product design team, not a default template.

### Principles
- **Mobile-first, app-like**: design for a phone in one hand first, then scale up to
  tablet and desktop. Keep primary actions within thumb reach; no hover-only behavior.
- **Clarity over decoration**: clear visual hierarchy, generous whitespace, one primary
  action per screen, scannable prices and savings (savings are the hero of the product).
- **Consistency**: use the existing tokens and primitives; never hard-code colors,
  radii, shadows or fonts. Extend the token set (`src/index.css` +
  `tailwind.config.js`) rather than adding one-off values.
- **Every state is designed**: loading (skeletons over spinners), empty (helpful copy
  + next action), error (plain-language message + recovery), and success feedback for
  every async action.
- **Ask before what can't be undone**: deleting a store, a product or a price, or
  throwing away typed answers, goes through `ConfirmSheet` first (list items keep their
  Undo toast instead).
- **Sheets show all their content**: `Sheet` grows to fit (up to the screen) and only
  scrolls inside when the content is taller than the screen; check new sheets at
  375×667 and 360×640.
- **Motion with purpose**: short, subtle transitions (150–300ms) that explain change;
  respect `prefers-reduced-motion`.
- **Accessibility is non-negotiable**: WCAG 2.2 AA contrast, visible focus states,
  semantic HTML, labelled controls and icon buttons, keyboard navigable, screen-reader
  friendly; 48px touch targets and 16px input text (see Conventions).
- **Performance is UX**: fast first paint, no layout shift, optimistic updates where
  safe, lazy-load heavy screens.
- **Copy**: short, friendly, specific microcopy; money always formatted via `useFmt()`
  (or `compare.fmt` in Compare).

### Design System in Code
- **Tokens**: `src/index.css` (`--paper`, `--surface`, `--ink`/`--ink-soft`/`--ink-faint`,
  `--line`, `--accent` family, `--warn-*`, `--danger*`, `--ok-ink`/`--ok-wash` (success,
  e.g. "Adds up"), `--r-card`, `--r-btn`, `--shadow-card`)
- **Tailwind mapping**: `tailwind.config.js` (`bg-paper`, `text-ink-soft`, `rounded-card`,
  `rounded-btn`, `shadow-card`, `font-display`, `animate-slide-up`, …)
- **Typography**: `font-display` (Bricolage Grotesque) for headings, `font-sans`
  (Hanken Grotesk) for body, `font-mono` (Space Mono) for figures where it helps
- **Primitives**: reuse `src/components/ui/` (`primitives.tsx` incl. `Toggle`/`ToggleTrack` and `Thumb` (a product's photo, else its line drawing on its aisle's tint), `ProductArt.tsx` (draws a picture from `src/lib/productArt.ts`), `Sheet.tsx` (a labelled `role="dialog"`; optional pinned `footer` for actions), `ConfirmSheet.tsx` (danger confirm), `AgeChip.tsx` (how old a price is: fresh / recent / old, wording from `describe.ageChip`), `Icon.tsx`)
  before creating new components; put new shared pieces there

### Using Claude Design
Involve **Claude Design** whenever the work is design-led rather than a small tweak:
- New screens, flows or features with UI
- Significant redesigns of existing screens, navigation or layout
- New visual language: components, iconography, illustrations, empty states,
  onboarding, marketing/landing pages
- Any time the right look or interaction is unclear and options should be compared

Workflow: explore and agree the design in Claude Design (mockups/prototypes, mobile
first, then tablet/desktop) → confirm the direction with the user → implement it with
the project's tokens and primitives → check the build against the design at 375px,
768px and 1024px+. Small fixes that stay inside the existing design system don't need
a Claude Design pass.

### UI Change Checklist
- [ ] Uses tokens/primitives only; no hard-coded colors, radii or shadows
- [ ] Looks right at mobile (375px), tablet (768px) and desktop (1024px+)
- [ ] Loading, empty, error and success states covered
- [ ] Contrast, focus, labels and keyboard access checked
- [ ] Motion is subtle and honours reduced-motion
- [ ] `npm run lint` and `npm run build` pass

## What to Avoid
- Don't add a test framework — no tests exist and none are expected
- Don't introduce CSS Modules or styled-components
- Don't write prices anywhere but `price_reports` (append-only; only the importer moves
  its own `import` reports' `observed_at`) — `current_prices` is written only by its trigger,
  and a report's status moves `pending` → `accepted` only there (when someone else agrees)
- Don't make the importer ignore robots.txt, hide its user agent, or work around a store's
  block (403/429/captcha/token gates) — record the store as not imported in
  `docs/data-sources.md` instead
- Don't add dark mode — `ThemeContext` is light-only by design
- Don't add Redux/Zustand — the context pattern is intentional
- Don't create SpendLess tables/functions in `public` or touch other apps' objects —
  everything goes in the `spendless` schema (shared Supabase project)
- Don't make Lists depend on the network — all list reads/writes go through
  `ListsContext` (IndexedDB first, then sync)
- Don't ship UI with hard-coded colors/sizes, unstyled default controls, or missing
  loading/empty/error states
- Don't commit secrets, ship a `service_role` key to the client, or weaken RLS/storage
  policies — see **Security**
