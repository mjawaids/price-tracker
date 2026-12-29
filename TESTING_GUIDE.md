# Testing Guide

SpendLess has no automated test suite (by design — see `CLAUDE.md`). Every change is
checked with `npm run lint`, `npm run build` and a manual pass of the relevant
sections below.

## Setup for a test pass

```bash
npm run build && npm run preview   # service worker + offline only work in a build
```

Test at three widths (browser device toolbar): **375px** (phone), **768px**
(tablet, collapsed sidebar) and **1280px** (desktop, full sidebar).
On tablet and desktop, the sidebar's profile button (and "Get the app" card) stay pinned
and fully visible on a short window or with many lists; the nav above them scrolls.
When nav items are hidden, the nav fades at the edge and a **More ⌄** button sits at the
bottom (tap it to scroll down; a top fade appears once scrolled). Windows ≤860px tall
show the install card as a single "Install the app" row.

## First run

On a device with no saved settings (clear site data, then sign up):
- [ ] A new account sees the welcome (*Get started*, "Step 1 of 2"); an account older
      than a day goes straight to the city.
- [ ] In Karachi: "You're in Karachi LIVE", *Start my first list* → Compare tab, Where to
      buy and Profile → Compare prices all on; prices in Rs.
- [ ] Another Pakistani city (e.g. Lahore): "Shared prices aren't in Lahore yet"; after
      starting there's no Compare tab, and Profile → Compare prices is off.
- [ ] Outside Pakistan (a VPN, or another country): that city and country; Lists only,
      and the currency is that country's (e.g. AED in Dubai).
- [ ] *Change* opens the city list; *My city isn't listed* → "Your city · Another city".
- [ ] Offline, or `/api/geo` not answering: Pakistan's time zone shows the city list; no
      city list at all (offline on a new device) still lets you start with Lists.
- [ ] A device that already had SpendLess open keeps its settings and never sees it.
- [ ] 320px, 375×667 and 768px: nothing cut off, the button stays at the bottom.

## Invite a friend

- [ ] Profile → Share SpendLess → *Invite a friend*: the sheet shows "Your invite says
      it's from <your first name>" (never your email), the link with *Copy*, and
      *Share invite* (the phone's share sheet; on a computer without one it copies).
- [ ] *Edit* the name: "Jay" saves; "visit scam.com" or a phone number is refused with
      a plain message; empty shows "a friend".
- [ ] Offline: the sheet says the link needs a connection, with *Try again*.
- [ ] Open the link in a private window: the address bar loses `ref=`, the sign-in page
      says "<name> invited you" and opens on *Create account*. A made-up code shows "A
      friend invited you".
- [ ] Sign up from the link: the inviter's Profile row and sheet show "1 joined". Signing
      in to an older account from a link, or opening your own link, adds nothing.
- [ ] Where to buy with savings: one "Know someone who shops here?" card under the
      total; *Invite* opens the sheet; × (or inviting) hides it for good on this device.
- [ ] Signing out forgets a kept invite link.

## Still-to-buy reminders (push)

Needs the deployed site (OneSignal only works on the real domain) and `VITE_ONESIGNAL_APP_ID`.
- [ ] Profile → Preferences → *Notifications*: one switch, "Still-to-buy reminders", with
      the rule under it. Turning it on asks the browser once; after *Allow* the sheet says
      "On for this device" and the Profile row says *On*.
- [ ] *Block* in the browser's question: the switch stays off with "Notifications are
      blocked for this site…". With an ad blocker that blocks OneSignal (e.g. Brave
      Shields): "Something on this device is blocking notifications…".
- [ ] iPhone/iPad in Safari (not installed): the sheet shows the three Home Screen steps
      instead of a switch. Installed from the Home Screen: the switch works.
- [ ] A second device signed in to the same account: the sheet says "On for your other
      devices…"; a device that already allowed notifications joins by itself.
- [ ] Lists: once something on the list is over a day old (and this browser was never
      asked), the card "Want a nudge when things sit unbought?" shows. *Remind me* asks
      the browser and shows "Reminders on…"; *Not now* hides it for 14 days; × for good.
- [ ] Actions → *Push reminders* → Run workflow (unticked): a dry run lists how many
      would get a reminder; nothing is sent.
- [ ] With an item over 2 days old, between 10:00 and 20:00 your time, a run with *send*
      ticked (or the next hourly run) delivers "You still have N things to buy. Shopping
      today?" (N across all lists; "… to buy on 2 lists." when open items are on more than
      one); tapping it opens the app on Lists. A second run sends nothing until the list
      changes (add or tick something), and never sooner than 2 days after the last one.
- [ ] Turning it off (Profile) stops reminders on every device. Signing out stops them on
      that browser.
- [ ] Switching accounts without signing out here (sign in as someone else in another
      tab): this tab drops the first account's reminders, even if the new account never
      turns them on.

## Back and gestures

On Android (installed app and Chrome), with the back button or gesture:
- [ ] With a sheet open (e.g. an item's sheet), back closes only the sheet.
- [ ] Compare → a product (Search → product): back returns to Search, then Prices, each
      scrolled where it was; back again goes to Lists; back on Lists leaves the app.
- [ ] Profile (from the tab): back goes to Lists.
- [ ] Scroll Prices down, open Search, then tap the Lists tab: Lists starts at the top
      (a tab switch never brings back another tab's scroll position).
- [ ] Open a product page, reload the page (pull to refresh, or the browser's reload),
      then press back once on Lists: it leaves the app (no extra press that does
      nothing).
- [ ] "Done at <store>" with a changed price: back asks *Discard your answers?*;
      *Keep editing* keeps the sheet; back on the question closes only the question.
- [ ] Closing a sheet with its × and then pressing back goes back a screen (no dead
      press), and on Lists one back leaves the app.
- [ ] The in-screen back buttons (Where to buy, product, Search) behave like back.
- [ ] Pull a bottom sheet down by its handle or title: the handle turns magenta and
      the sheet follows; past ~a thumb's length (or a flick) it closes, else it slides
      back. Pulling the list inside the sheet scrolls it instead. Buttons in the
      header still work.
- [ ] The Where to buy walkthrough closes on back.
In the installed app on iPhone/iPad:
- [ ] On a screen you can go back from, a swipe from the left edge shows a bubble with
      a back arrow that turns magenta past the mark; letting go goes back, letting go
      early doesn't. On Lists with nothing open, nothing appears.
On desktop:
- [ ] The browser's back button closes sheets and screens the same way; reloading on
      any screen opens Lists, and back after that leaves the site as before.

## Lists (default section)

- [ ] First sign-in lands on an empty **Groceries** list with "Tap to add" chips.
- [ ] Typing `bread` + Enter adds it; the field stays focused for the next item.
- [ ] Quantities parse: `2 milk` → Milk ×2, `milk x2`, `eggs 12`, `atta 10 kg`, `1kg sugar`.
- [ ] Adding an item that's already on the list bumps its quantity (toast says so).
- [ ] Typing shows suggestions (your history first, then common items) with their aisle.
- [ ] Pasting several lines (`- milk`, `1. bread`) adds them all.
- [ ] Items are grouped by aisle; unknown items go under **Other**.
- [ ] Each row shows a drawing of the item on its aisle's colour between the tick and the name: `bread` → loaf,
      `pyaz` → onion, `anday` → eggs, `masoor` → daal bowl; an item we can't place shows its aisle's drawing,
      or a basket under **Other**. A ticked item's drawing fades. Dragging an item shows the same drawing.
- [ ] List options (⋯) → turning off **Group by aisle** shows one list in the order items were added
      (no aisle headings, one column on desktop), each item showing its aisle (dot + name) under its
      name with any note after a "·"; it stays off after a reload and offline, and turning
      it on brings the aisles back.
- [ ] Tapping the circle ticks an item → it moves to **In cart**, with **Undo**.
- [ ] Phone only: swipe right ticks, swipe left deletes (with Undo).
- [ ] Tapping an item opens details: rename, quantity, unit, aisle, note, delete.
- [ ] In details, the aisle row opens on the current aisle and can be scrolled freely (it doesn't
      jump back while you scroll or type); **Delete** / **Done** stay visible at the bottom even on a
      short window (the fields scroll above them).
- [ ] **How much**: type 750 with *g*, 2.5 with *kg*, or 1,5 (comma decimals) and leave the box or
      press Enter: it saves and the row shows it. − / + move by 50 for g and ml, ½ for kg and L,
      otherwise 1 (the step shows next to them, e.g. "± 50 g"); − below one step clears the
      quantity. Letters are ignored (the box goes back); 0 or empty clears it; over 9999 becomes
      9999. Works offline. The unit chips wrap onto a second row on small phones.
- [ ] Grouped by aisle: hold an item (about a third of a second) and drag it onto another aisle:
      that aisle gets a magenta ring and "drop to move here"; letting go moves it and a toast says
      the next time you add it it goes there too (add it again later to check). A quick swipe
      still ticks / deletes; scrolling still scrolls; a tap still opens details. With a mouse,
      drag after a few pixels. Not in store sections or the ungrouped list.
- [ ] Long names, notes and planned product names wrap to two lines instead of being cut off
      (open the item for the full text). Shared shops show their area on a second line
      ("Imtiaz" / "DHA Phase 6") in store sections, Where to buy, product prices, Stores and the
      store picker. Buttons such as *Just this time* / *Save as my usual* wrap on a 320px screen.
- [ ] **Clear** hides ticked items; they still appear under **Often** next time.
- [ ] Shopping progress ("3 of 10 in cart") shows once something is ticked;
      ticking everything shows **All picked up**.
- [ ] List switcher: create, rename, delete lists; counts are right.

## App updates (new deploy)

- [ ] Build and serve version A (`npm run build && npm run preview`), open the app.
- [ ] Stop the server, change anything, rebuild and serve again (version B).
- [ ] Back in the open tab, switch away and back (or wait an hour): a toast at the top
      says **A new version is ready** with **Update** and a close button.
- [ ] **Update** reloads into version B (Profile shows the new version on a CI build);
      Lists data and unsynced changes are still there.
- [ ] Closing the toast hides it; closing every tab and reopening runs version B.
- [ ] With an update waiting, leaving the app for 30+ min and coming back applies it
      without a prompt.

## Installing the app

Use a production build (`npm run build && npm run preview`) — the dev server has no
service worker.
- [ ] Signed out: the sign-in screen shows **Install the app**; it opens the install sheet.
- [ ] Chrome/Edge (desktop or Android): **Install SpendLess** opens the browser's dialog;
      accepting shows "Installed!" and the app opens in its own window.
- [ ] Inside the installed app: no install button or banner; Profile → App says
      **Installed on this device**.
- [ ] Uninstall it, reload in the browser: the banner and **Install the app** come back
      and install it again.
- [ ] iPhone/iPad (Safari and Chrome): the sheet shows Share → Add to Home Screen steps;
      the banner shows on first visit, and closing the sheet or **Not now** hides it.
- [ ] Mac Safari shows File → Add to Dock; Firefox desktop shows the "other browser" tip.
- [ ] Signed in: Profile → App → **Install the app** (or **Install the app again**) works.
- [ ] Desktop (≥1100px): a **Get the app** card sits above the profile button; tablet
      (768–1099px) shows a download icon button there instead. Both open the install.
- [ ] Mobile Lists header shows a **Get app** pill next to ⋯ — but not while the banner
      is showing; after **Not now** on the banner the pill appears.

## Offline (Lists)

- [ ] Go offline (DevTools → Network → Offline): banner and "Offline" badge appear.
- [ ] Add, tick, edit and delete items while offline — all work instantly.
- [ ] Reload while offline: the app opens and the changes are still there.
- [ ] Go back online: the badge returns to **Synced** and the pending count clears.
- [ ] Open the app on a second device/browser with the same account: changes appear.
- [ ] Sign out with unsynced changes shows a warning before discarding them.

## Tips

- [ ] A fresh account sees tips one at a time (tick, aisles, details, clear, often…).
- [ ] **Got it** dismisses a tip for good (survives reload); **Hide tips** turns all off.
- [ ] Profile → Help → **Tips** toggles them; **Show tips again** resets them.
- [ ] The add box placeholder rotates through examples when idle.

## Where to buy

- [ ] A list with open items shows the **Where to buy** chip; tapping it opens the plan.
      The walkthrough appears the first time (and can be replayed from Profile → Help).
- [ ] No city chosen yet: the plan asks for a city, then the stores to compare (Skip works).
- [ ] The plan shows Cheapest and, when they exist and differ, One stop, Delivered
      (online stores only) and Fewer stops; totals include delivery fees; savings compare
      with the best single store.
- [ ] "We picked these" lists assumed items; tapping one opens the item choice sheet
      (Exactly this one / *Brand*, similar size / Any brand, similar size). *Just this
      time* changes only this item; *Save as my usual* applies to every list.
- [ ] *Brand, similar size* shows "Brands you're happy with" chips (brands with a product
      around that size, the chosen product's first). Tick Olper's, Dayfresh and Pakola,
      save as usual: the option and the plan read "Olper's, Dayfresh or Pakola, …", the
      plan picks the cheapest of the three and never a cheaper unticked brand (Dairy
      Omung). Unticking the chosen product's brand moves the choice to the next brand;
      the last brand can't be unticked. Reopening the sheet shows the same brands.
      An older usual (one brand) still means that brand only.
- [ ] The item choice sheet ("Which eggs?") shows each product once, with no prices or
      store names (CHEAPEST / USUAL tags only; "Not at your stores yet" when no store you
      compare has it). The same product at two stores under slightly different names
      ("Haleeb Asli Milk 1000ml" / "1 Ltr") is one row; saving it as *Exactly this one*
      finds it at both stores. "eggs" lists eggs only: no egg noodles, egg pudding,
      dog food or chocolate surprise eggs, and Omega-3 eggs show as 6 or 12, not 3.
- [ ] Edit a plan: tap an item in a store card → "Where to buy <item>" (its price at the
      plan's stores, "our pick" ticked, *Change the product*). Another store moves only
      that item: a toast gives the new total, "Edited · 1 change" with *Back to our pick*
      appears, the item gets *Your pick* ("Rs 15 more than <store>"), both stores' totals
      and delivery fees change and the hero says "Rs 15 more than our pick". Switching
      Cheapest / One stop keeps the edit. *Anywhere* lists it under "You'll buy
      anywhere". Moving an item to an online store below its minimum order shows the
      warning; *Use this plan* still works. *Back to our pick* restores everything.
      *Use this plan* after edits: the list's store sections and banner total match.
- [ ] **Use this plan** returns to the list split by store, with a plan banner
      (Change / Clear), a Stores/Aisles switch and *Shop here* on each store.
      *Open* on an online store opens its website in a new tab.
- [ ] Renaming a planned item clears its plan and pinned product.
- [ ] Offline: the plan still opens from saved prices, with an offline note.
- [ ] Profile → Compare prices **off**: no chip, no store sections, no Compare tab
      (bottom bar or sidebar), no *Your contributions* or walkthrough row in Profile,
      lists look as before, and ticking asks no prices. On again: all of it is back.
- [ ] The **x** on the chip turns Compare prices off (with a toast saying where to turn it on).

## Compare

- [ ] With Compare prices on, the tab bar shows **Lists · Compare · Profile**; Compare has Prices · Stores ·
      Contribute (desktop: sidebar items + a top bar with search and the city).
- [ ] Prices opens on a list of products (aisle chip *All* selected, other aisles filter it): each row
      shows the cheapest price in the city in large figures ("from" when 2+ stores), where, how many
      stores have it, and how old the price is; search results use the same rows. A product page shows
      prices at your stores and other stores with unit prices and how old each price is.
- [ ] Products without a photo show a line drawing of what they are on their aisle's colour (Prices, search,
      the product page, "Which eggs?", Your products); one with no type gets its aisle's drawing, else a basket;
      a product's own photo still wins.
- [ ] Product page → **Add to list** adds it to the active list with that product pinned;
      adding it again bumps the quantity.
- [ ] Stores: choose your city; *Choose* picks the stores to compare (left as it is = the
      online stores and your own); add, edit and delete a store of your own (website must
      be http(s)).
- [ ] Contribute: find a product → add a price (or mark out of stock); "Not here? Add …"
      creates your own product (brand, type and size are read from the name), then asks
      for its price. Your products: add, edit, delete, and add/replace/remove a photo
      (stored in `spendless-product-images` under your `<user id>/` folder).
- [ ] A price more than 40% off the current price at a shared store says it's kept for you.
- [ ] Add a price: the store chips are the stores you compare; *Another store…* opens the
      store picker (Online / In a shop, search, branches grouped by chain).
- [ ] Offline, Compare shows the offline notice and saved prices; adding is disabled.
- [ ] Profile → Help → **How SpendLess works** opens the help topics; the "?" buttons in
      the plan open the matching topic.

## SpendLess Pro
Before sales open (`docs/deployment.md`):
- [ ] Where to buy shows every option, no limits, no upsell; Profile has no *Your plan*
- [ ] `/get-pro?plan=yearly` signs you up, then says everything in Pro is on, with no checkout

With sales open:
- [ ] Free: Where to buy shows one store and what a split saves; tapping an item changes its product
- [ ] Free: the 4th receipt in a month is refused, also a shared one; undoing one gives it back
- [ ] `/get-pro?plan=monthly` signed out: *Create account* → sign in (also with Google) → checkout with the monthly price
- [ ] The same outside a live city: Compare prices is on, and after paying it leads to *Add your stores*
- [ ] After paying, Pro turns on without a reload; *Manage plan and invoices* opens Paddle
- [ ] After cancelling, Pro stays until the end of the period, then Free with all data
- [ ] An account from before sales opened: the beta notice once, Pro for 12 months, nothing to buy
- [ ] Offline after opening once: a member still has full plans
- [ ] `/?source=play` on Android: no prices, *Get Pro*, Pricing or Refund links; `/pricing` and
  `/get-pro` go to the app; support is an email; the same after opening from a notification
- [ ] Profile → Account → *Delete account* opens `/delete-account` in the same window; the page
      also loads signed out, and *Email a deletion request* starts an email to
      support@ibexoft.com with the subject filled in

### Android app (after each build, on a phone; see `android/README.md`)
- [ ] No browser bar at the top (needs `/.well-known/assetlinks.json` live, and Chrome as the
      default browser)
- [ ] Signing in with Google comes back to the app
- [ ] A `/get-pro` link tapped in an email or on a web page opens the browser, not the app;
      `https://spendless.ibexoft.com/` opens the app
- [ ] Share a screenshot and a PDF from another app to SpendLess: "Read this receipt?" opens
- [ ] Turning on reminders asks for Android's notification permission

## Receipts (Compare → Contribute → Add a receipt)

Use a recent order of your own (under 90 days). Nothing is uploaded: check the Network
tab — reading fetches only `/ocr/<version>/…` (first picture or scanned PDF only) and
`/pdf/<version>-legacy/…` (first PDF only); Save makes one `rpc/save_receipt` call (new
medicine products and all the prices, in one transaction) and re-reads those prices.
- [ ] **Screenshot or image**: pick one or more screenshots of one online order (more than
      6: the review says how many weren't read). The
      first time, "Get the receipt reader" shows the size (≈6 MB) and Data Saver / offline
      notes; *Download and read* shows progress, *Cancel* stops it. Later pictures don't ask.
- [ ] **Take a photo** (phone/tablet): the camera opens; a flat, well-lit till receipt
      reads; a blurry one says "We couldn't find any prices" with what to try.
- [ ] **PDF**: an order invoice PDF goes straight to the review (no reader download); a
      scanned PDF (pages that are pictures) asks for the reader first ("This PDF is a
      scan…"), then reads. A password-protected PDF says "This PDF is locked"; a damaged
      one "We couldn't open that PDF"; over 10 MB "This PDF is too big"; on an old
      browser (before Chrome 125 / Safari 18) "PDFs can't be read on this browser".
      The first PDF while offline says "The reader didn't start"; *Try again* works once
      back online.
- [ ] **Paste text**: an order email's text reads the same way.
- [ ] **Outside Pakistan** (Profile → city *Another city*, currency USD / GBP / EUR, *Compare
      prices* on): a US, UK or euro receipt finds its items and says "Adds up"; "2 @ 1.50" is
      two at 1.50; a weighed item is priced per lb or kg; coupons and tax are under *Not products*.
- [ ] Review: store, date and "Adds up" chips. Online orders pick the online store;
      in-store receipts never go to the online store (the store picker opens instead).
      *Where was this?* → Online / In a shop, search, *Add a shop that isn't listed*
      (private, only you see its prices).
- [ ] Ready lines are ticked; *Check this* (cut-off names, unsure, hard to read) and
      *Which product is this?* lines aren't. *Choose* → suggestions, search, *Add as my
      product*, *Not a product*, "Remember this for …". Tap a line to edit its price for
      one, quantity bought, and *Save this price*.
- [ ] A pharmacy receipt puts medicines under **Medicines · only for you**; saving makes
      them your own products (another account can't see them or their prices). Saving
      a medicine again — the same receipt, another shop, another device — reuses that
      product (Compare → Contribute → Your products shows it once).
- [ ] When a save is refused (daily limit, a date over 90 days), no new products appear
      under Your products.
- [ ] *Save N prices* → "N prices saved" with what was shared, kept for you (far from the
      usual price), remembered, and not added. **Undo** takes them back and returns to
      the review. Adding the same receipt again shows its lines under **Already added**,
      and lines you chose last time match on their own.
- [ ] A receipt older than 90 days says "Too old to add", with *Wrong date?*.
- [ ] Offline at review: "Connect to save N prices" (nothing lost); back online, Save works.
- [ ] Leave the screen while reading or reviewing: Contribute shows *Finish your
      receipt*, and the review is still there. An app update doesn't auto-reload while
      a receipt is open.
- [ ] Profile → Compare prices → Add receipts **off**: Contribute's card says it's
      off and opens Profile; the screen shows "Receipt import is off" with *Turn on*.
- [ ] Sign out and back in: remembered choices are gone (IndexedDB
      `spendless-receipts-<uid>` deleted).

### Share to SpendLess (installed app on Android)

Needs a deployed build, installed from Chrome. Android picks up a changed share menu
when the installed app is opened and its manifest is a day old, or on a fresh install.
- [ ] Gallery → a screenshot → Share → SpendLess: the app opens with "Read this
      receipt?" ("You shared 1 image…"); *Read receipt* reads it (asking for the reader
      the first time); *Not now* drops it.
- [ ] Files or WhatsApp → a PDF invoice → Share → SpendLess: "You shared a PDF…" → review.
- [ ] Share a PDF and a screenshot together: "You shared 1 image and a PDF…" → one review
      with the items from both. More than 6 pages and pictures in all: the review says
      "Only the first 6 pages were read · N more weren't". Two different orders shared
      together: the review says "1 file wasn't added" (a separate receipt). Files shared
      with text: the sheet says the text isn't read.
- [ ] Gmail → an order email → Share (text) → SpendLess: "You shared some text…" → review.
- [ ] Share while signed out: sign in, and the question is still asked (within 30 minutes).
- [ ] Sharing reloads the app: an unsaved receipt you were checking is gone (expected).
- [ ] Profile → Compare prices → Add receipts off (or Compare prices off): the sheet offers *Turn on and read*, which turns both on.
- [ ] Sign out with a share waiting: it's gone (Cache Storage `spendless-share-inbox`).
- [ ] iPhone: SpendLess isn't in the share menu (no web share target on iOS); the PDF
      tile and Paste text work.

## Store price import

- [ ] Dry run of each changed source (no database needed):
      `NODE_USE_ENV_PROXY=1 node --experimental-strip-types scripts/import/run.ts --dry-run --source <id> --max-pages 20`
      — robots.txt line shows the group used; type, size and match-key coverage look sane;
      the sample prices match the store's website; pharmacy/cosmetics aisles are "left out".
- [ ] Against a local copy of the schema (`SUPABASE_DB_URL=…`), run a source twice: the
      second run reports `changed 0` and `new_products 0`, and adds no rows to `price_reports`.
- [ ] As `anon`/`authenticated`, `select` from `spendless.store_listings` and
      `spendless.import_runs` is refused.
- [ ] `/bot` loads (also signed out) and its contact links carry `utm_content=bot_page`.
- [ ] After the first real run: Compare → Stores lists the new Karachi stores with their
      delivery fees, and Where to buy can pick them.

## In-store branches (Karachi)

- [ ] Catalog jobs → `add-branches` dry run against a local copy of the schema
      (`SUPABASE_DB_URL=… node --experimental-strip-types scripts/seed/add-branches.ts`)
      lists 26 new; `--apply` adds them; a second run says "Nothing to write"; a branch set
      to `"status": "closed"` reports one change. A file outside `scripts/seed/branches/`,
      a duplicate id, an 81-character name, or a chain with no public online store in the
      city is refused before anything is written.
- [ ] Compare → Stores: *Online in Karachi*, then *Branches · 26* with a search and one
      card per chain ("Imtiaz · 14 branches"); a card opens on tap; searching "gulshan"
      shows Imtiaz · Gulshan. Each branch says "In My stores" or "Not compared".
- [ ] A branch's sheet shows its address (or that none is published) and phone, and
      *Add to My stores* / *Remove from My stores*.
- [ ] With nothing picked, Where to buy compares the online stores (and your own) only.
      *Choose* → *In a shop near you* → tick a branch → Save: plans can now use it, and
      the header says "Comparing N of M". Unticking it again saves no picks.
- [ ] A product page lists branch prices under *Other stores*: the cheapest 6, then
      *Show all N*; "Out of stock lately at" lists three names, then "+N more".
- [ ] A till receipt from Imtiaz that prints "Nazimabad" picks Imtiaz · Nazimabad; one
      that names only the chain opens *Where was this?* on the Imtiaz branches.

## Shared shops (suggested by people)

Use generic test accounts and shops only. The job runs as a rehearsal (rolled back)
unless `--apply` is given.

- [ ] Compare → Stores → edit one of your in-store shops: *Share this shop* (not on an
      online shop, nor in a city without shared prices). The sheet prefills the shop's
      name and the area its address starts with; typing "joh" offers Gulistan-e-Jauhar.
      The preview reads "Shared as <shop> · <area>" with what's shared; the copy says
      "enough people", never a number.
- [ ] Picking a chain with shared shops (Imtiaz) lists them under *Already shared*;
      "That's my shop" (or an area that matches one) turns the button into *Move my
      shop into it*.
- [ ] After *Suggest this shop*, the shop's sheet says "Suggested as …" with *Withdraw*
      and its row on Stores shows *Suggested*; *Withdraw* brings *Share this shop* back.
      A shop without a city gets the current one first. Offline, the button is disabled.
- [ ] A receipt saved at your own shop: the "just for you" banner has *Share this shop*.
- [ ] As a signed-in user (RLS), against a local copy of the schema: suggesting someone
      else's, a shared, an online or a closed shop, or one in a city that isn't live, is
      refused (42501); a second suggestion for the same shop is refused (23505); the
      11th waiting one is refused (54000); names with "·", a web address, a phone number
      or control characters are refused (23514); a client-sent status, user or city is
      overridden; updates change nothing; a promoted suggestion can't be withdrawn.
- [ ] `SUPABASE_DB_URL=… node --experimental-strip-types scripts/seed/promote-suggestions.ts
      [--min-people N]`: one person fewer than the minimum → nothing; reaching it → a new
      shared shop; an account or shop under 7 days old, a suggestion under a day old, or
      prices for fewer than 3 products don't count. A suggestion matching an existing
      shared shop moves into it (once it's a day old), whatever the minimum; one matching a closed shared shop is declined.
- [ ] After `--apply`: each person's latest prices there are copied to the shared shop
      (`created_at` ≥ 25 h back, an outlier `pending`), their own products' prices stay
      visible to them only, My stores swaps only where the shop was picked, planned list
      items point at the shared shop, the private copy is closed, and a second run adds
      nothing. A planned item set back to the old shop is re-pointed on the next run.
- [ ] In the app afterwards: "Your shop is now shared" shows once on Prices (and Stores);
      *See the shop* opens it with *Remove from My stores* (a user without picks has it in
      the default set); Contribute's count doesn't double; a receipt never picks the
      closed copy; the product page shows no prices at the closed copy.
- [ ] `close-branch.ts --store-id <id>` (dry run, then `--apply`): the shop closes,
      private copies reopen, picks and list items go back, suggestions are declined, and
      the next nightly run declines new suggestions for that shop.

## Duplicate products (merges)

Against a local copy of the schema (all migrations), with generic test data.

- [ ] Import a store with two listings of the exact same name (one out of stock): one
      product, priced by the in-stock one; a later run reading only one of them keeps the
      cheaper in-stock price. Two differently named listings sharing a key still match on
      their own. A listing named "#N/A" is left out.
- [ ] `merge-products.ts --auto` (dry run, then `--apply`): the same name and size at two
      stores, prices within 25%, become one (the one with more listings, then the older,
      stays); 1.4× apart they don't. "#N/A" is retired. A second run merges nothing.
- [ ] Key change: a product with an old-format key shared by two stores, and a "Day
      Fresh" twin at a third store. Import the three stores: the first re-keys the shared
      product in place (`k2|dayfresh|…`), the second matches it, the third moves to it
      with `moved_from` set. `--auto --apply` then merges the left-behind product (rule
      `import`) and moves its pinned list item.
- [ ] Rules: same key + same name words at two stores, prices within 25% → `same-key`;
      the same key 2× apart → not merged; "Kulfa" / "Kulfi" within 15% → `near-name`;
      "Shan Ginger Paste" / "Shan Garlic Paste" (same key, different words) → not merged.
- [ ] People's reports (no moderator): three week-old accounts with no prices say a pair
      is one → not merged; three contributors (prices for 3 products) → `reported`; three
      "same" against four "not the same" → not merged. With the merge a day old, four
      "not the same" against three "same" → undone (`people`); the next night nothing
      re-merges it; five new "same" reports made after the split → merged again. A pair
      split for `store-lists-both` stays apart whatever people say.
- [ ] Undo keeps later edits to usuals: a usual with [B, C] (reference B) and one with
      [B, A]; merge B into A; add D to both; undo → [B, C, D] (reference B) and
      [A, D, B]. A usual that no longer has A is left as it is.
- [ ] Undo on evidence: with merges a day old, a store listing both sides under
      different names → undone (`store-lists-both`); three contributors saying *Not the
      same* (and none saying same) → undone (`people`). The next `--auto` doesn't merge
      them again, and an import of the undone product's store keeps it apart.
- [ ] Product page (375 / 360 / 1024 px): a shared product shows *Same as another
      product?*; the sheet suggests similar products (same type and size, shared name
      words; never on a shared brand alone) and searches by name; *These are the same
      product* → toast, the report listed with *Undo*. A product with merged names shows
      "Also sold as" with *Not the same?* (sheet → toast, then "You said they're different"
      with *Undo*). Offline, the buttons are disabled. Your own products show none of it.
- [ ] `duplicate_reports` as a signed-in user: only your own rows are visible; `user_id`
      is always you; `not_same` only for a merged product; the same pair twice (either way
      round) is refused while the first is live; withdrawing (setting `withdrawn_at`) works
      once and can't be undone, and nothing can be deleted or edited otherwise; report,
      withdraw and resubmit 30 times in a day — the 31st submission is refused.
- [ ] After a merge: the old product's listings, everyone's pinned and planned list items
      and usuals point at the one it became; each store's latest price is copied
      (`copy_of`); the old one is out of stock where it was imported; Your contributions
      counts a person's price once.
- [ ] As a signed-in user, a price report, a list item upsert or a usual naming the merged
      product lands on the one it became; `product_merges` can't be read.
- [ ] `--pairs "<from>><into>"` merges an approved pair (a pair of the same id is
      refused); `--undo <id>` brings the product, its listings, list items and usuals back,
      deletes the copies, and the next `--auto` keeps the pair apart.
- [ ] In the app: merged and retired products are gone from Prices and Search; opening an
      old link to a merged product shows the one it became; a retired one says "This
      product isn't sold any more"; a list item pinned to a merged product still plans.

## Price checks (held prices, Wrong price?, reporter trust)

Use generic test accounts. Against a local copy of the schema unless noted.

- [ ] A price more than 40% from a shared store's current price is saved as held: the
      toast says "Saved for you … counts for everyone once someone else sees the same",
      the product page row says "your price" with "Only you for now", and other people
      still see the old price.
- [ ] A second account reports within 10% of it (within 14 days): both reports become
      `accepted` at once and the shared price moves; the first account's row loses
      "Only you for now" after a refresh. More than 10% apart, more than 14 days apart, or
      the same account again: still held. An import report at about the same price
      accepts it too.
- [ ] Product page → *Wrong price?* (only on a shared store's price, not your own price or
      shop; disabled offline): *It's a different price* saves a normal price (held when
      far off); *They don't sell it any more* marks it out of stock; *It's wrong, I don't
      know the price* says "once someone else says so too…".
- [ ] A second account says the same price is wrong: the toast says it's now marked, the
      row is listed last with "Some people say this is wrong" and no BEST badge, and the
      price is left out of Where to buy, Prices and Search (the user's own newer price
      there still counts). A newer price (or the next import's) clears it.
- [ ] `SUPABASE_DB_URL=… node --experimental-strip-types scripts/seed/reporter-trust.ts`
      (dry run, then `--apply`): fewer than 5 comparable prices → weight 1; an account
      whose prices match others' → up to 1.2; one whose prices are far off → down to 0.5;
      one wrong account can't pull down people who agree with everyone else. The log
      shows counts only. `reporter_trust` can't be read as `anon` or `authenticated`,
      nor can they run `refresh_current_prices()`.

## Price checks while shopping, age chips, Your contributions

Use generic test accounts, on a list with a plan applied (Where to buy → Use this plan).

- [ ] Tick a planned item: the toast says "<item> is in your cart · Undo" and "Was it
      Rs 210 at <store>?" with the product and area (" each" for several packs). **Yes** →
      "Thanks — Rs 210 confirmed at <store>" (a `confirm` report). **No** → "What did you
      pay?": a price far from the usual one gets "Saved for you…"; "They didn't have it"
      marks it out of stock (`trip` reports).
- [ ] **No** → *Where you bought it* → *Change* → another store → a price → *Save price*:
      one report at that store only, the toast names it, and the item's plan moves there.
      With "<planned store> didn't have it" on, the planned store also gets an
      out-of-stock report (and nothing else).
- [ ] Item details on a planned item: "Buying at <store> · Change" → "Where to buy
      <item>" lists its price at each store, cheapest first, the current one ticked.
      Another store moves just that item (section, subtotals and banner total update);
      *Anywhere* puts it in the "Anywhere" section. Works offline.
- [ ] After ticking something on a planned list the banner says "· N left" and
      **Re-plan**; Where to buy then plans only what's left. Store headers read
      "x of y done · ~Rs … left".
- [ ] Tick a store's last open item with two or more unanswered: "Done at <store>" lists
      them with prices and age chips. Change one, mark one "Wasn't there" and one "Bought
      elsewhere" (no report for it; all bought elsewhere → *Done*, nothing saved), then *Not now*
      → "Discard your answers?" (*Keep editing* keeps them) → *Save N answers* → "Thanks —
      N answers saved." *Not now* without edits: no more questions there on that list today.
- [ ] Profile → Compare prices → *Ask for prices while I shop* off: ticking asks
      nothing. Your own price from today isn't asked about.
- [ ] Offline in the shop (open a price sheet once online first if the service worker
      isn't installed yet): answering says "Saved on this device…"; back online, the
      answers are sent (one request) and the queue in localStorage is empty. Signing out
      deletes the queue and the answered items.
- [ ] Age chips on product rows (Prices, Search, item choice), product pages, Where to
      buy, list store sections and the price sheets: green Today / Yesterday / 2 days,
      grey up to 4 wks, amber Old · <month>.
- [ ] Compare → Contribute: the dark *Your contributions* card (this month, shared, only
      you for now). The screen: tiles, *Where they stand* (adds up to all time), recent
      prices by day and store with chips, *Show older*, the bin → "Remove this price?" →
      *Remove price* → "Price removed" and the counts update. Profile → Your prices opens
      it too. Empty account: "No prices yet". Offline: the last 30 days with "—" for all
      time. A failed read: "Couldn't load your older prices" + *Try again*.
- [ ] `spendless.my_contributions` as two accounts (local copy of the schema): each sees
      only their own counts, the parts add up to the total, `anon` can't run it.
- [ ] Deleting your own store or product asks first ("Delete <name>? … can't be undone").
- [ ] At 375×667 and 360×640 no sheet scrolls inside: item details, What did you pay,
      Where to buy <item>,
      Done at <store> (also while editing), Wrong price, Remove and the confirmations.

## Upgrading an existing account

- [ ] An account with an old Compare cart gets a new list "From Compare cart" (once, with
      pinned products and quantities); its old stores, products and prices appear as
      private ones.
- [ ] "New: Where to buy" shows once for an account with earlier activity, and never for
      a new account.

## Support link

- [ ] **Contact support** opens https://ibexoft.com/contact in a new tab with
      `utm_source=spendless&utm_medium=referral&utm_campaign=support` and `utm_content`
      `auth` (sign-in screen), `site_footer` (Pricing/Privacy/Refund/Terms footer),
      `app_profile` (Profile → Help), or `pricing_page` / `privacy_page` / `refund_page` / `terms_page` / `delete_page` /
      `bot_page` (the "Contact us" links in those pages' text). Only `/terms` and `/delete-account` show an email address.
- [ ] Sign-in screen, both tabs: "New accounts get product news and offers by email. You can
      unsubscribe at any time." A new account appears in Brevo's SpendLess list within about
      15 minutes of opening the app.
- [ ] Sign-in screen: "By continuing you agree to Terms & Privacy Policy" links to the
      app's own `/terms` page and to the Ibexoft privacy policy on ibexoft.com (new tab; in the
      Google Play app the policy opens with `view=app`, without the site menu).

## Data separation (Supabase)

- [ ] Network requests to `/rest/v1/…` send `Accept-Profile: spendless` /
      `Content-Profile: spendless` headers (the client is pinned to the `spendless` schema).
- [ ] `node scripts/check-migrations.mjs` passes (no migration touches `public`).
- [ ] Profile: upload a new photo, then remove it. Uploads go to `spendless-avatars`
      under your own `<user id>/` folder; a Google photo is never deleted.

## After a production deploy

- [ ] The GitHub Actions run is green and a `vYYYY.M.N` release was created.
- [ ] Profile shows the same version (`SpendLess · v2026.10.N (commit)`).
- [ ] https://spendless.ibexoft.com/terms and `/bot` load directly (SPA redirect works), and
      `/privacy` goes to https://ibexoft.com/privacy-policy/, also where the app was opened before.
- [ ] Sign in, add a list item on one device, see it on another.
- [ ] Compare data (your stores, products and prices) is still there; an old cart is now
      the "From Compare cart" list.
- [ ] `https://spendless.ibexoft.com/onesignal/OneSignalSDKWorker.js` is served as
      JavaScript (the smoke test checks this too).

## Accessibility & design

- [ ] Keyboard: every control is reachable with Tab and shows a visible focus ring.
- [ ] Icon-only buttons have labels (screen reader or `aria-label`).
- [ ] Touch targets are at least 44–48px.
- [ ] `node scripts/check-contrast.mjs` passes after any colour token change.
- [ ] With "reduce motion" enabled in the OS, animations are effectively off.
