# SpendLess browser extension

A toolbar popup for Chrome and Microsoft Edge that adds to a SpendLess shopping
list without opening the app. One build serves both stores.

## What it does

- **Quick add**: type "2 milk" or "1kg sugar" and press Enter. It uses the app's
  quick-add parser and aisle dictionary, and an item already on the list gets its
  quantity raised (or comes back if it was ticked off), the same as in the app.
  `Alt+Shift+S` opens the popup (people can change it in the browser's shortcut
  settings).
- **Right-click selected text** → *Add "…" to SpendLess* puts the text in the add
  box. A selection of several lines, like a recipe's ingredients, becomes one
  item per line, with bullets and numbering taken off.
- **The list**: what's still to buy, grouped by aisle in the app's order, and
  what's in the cart. Tick items off or put them back. People with several lists
  pick one; the extension remembers it.
- **Offline**: every change is saved on the device first, then sent. The service
  worker retries once a minute until the server has it. The last copy of the
  lists is shown while offline.

Price comparison, Where to buy and receipts stay in the app. The extension has no
analytics and no access to the pages people visit: the only page content it gets
is text someone selects and sends through the menu.

## How it fits together

| File | Purpose |
|---|---|
| `public/manifest.json` | Manifest V3. **The version is raised here by hand**, and raising it is what publishes an update (below) |
| `src/popup.tsx`, `popup.css` | The popup, with the app's colour tokens and bundled fonts |
| `src/background.ts` | Service worker: right-click menu, Google sign-in, retries |
| `src/lists.ts` | The rules: lists with waiting changes on top, quick add, ticking |
| `src/store.ts` | chrome.storage copies, the queue of waiting changes, and the requests |
| `src/google.ts` | Google sign-in through `chrome.identity` |
| `src/supabase.ts` | Supabase client (`spendless` schema) with its session in `chrome.storage` |
| `src/draft.ts`, `links.ts` | The unsaved text and selections, links with UTM tags |

It reads and writes only `spendless.lists` and `spendless.list_items`, under the
same row-level security as the app. New items are inserted with their own id, so
sending one twice can't add it twice; ticks and quantity changes are updates of
just those columns, so they don't overwrite other edits made in the app. The
server sets `updated_at`, so the app picks the changes up on its next sync.

Permissions: `storage` (session, lists copy, waiting changes, unsaved text),
`identity` (Google sign-in), `contextMenus` (the right-click item), `alarms`
(retries). No host permissions: Supabase allows requests from any origin.

## Build and try it

```bash
npm run build:extension    # needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, as the app does
npm run extension:test     # the rules, without a browser
npm run extension:check    # uses it in Chromium against a fake server, saves screenshots
```

Then open `chrome://extensions` (or `edge://extensions`), turn on Developer mode,
choose **Load unpacked** and pick `dist-extension/`.

## Publishing an update

Raise `version` in `public/manifest.json` in the pull request. When it merges to
`main`, `.github/workflows/extension-publish.yml` checks the extension, packages it,
waits for the app's own deploy of that merge to succeed, and submits it to both
stores. A merge that doesn't raise the version sends nothing.

- Both stores still review each update before people get it.
- Only the package is sent. Store text, screenshots and privacy answers are edited
  in the [Chrome dashboard](https://chrome.google.com/webstore/devconsole/) and
  [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/overview).
  No reviewer notes are sent with an Edge update.
- The stores are separate jobs, so one can fail while the other goes through. The
  failed job says why. After fixing it, use **Re-run failed jobs** on that run.
- If the app's deploy fails or is replaced by a newer one, nothing is sent. Once the
  site is up to date, run the workflow by hand with **publish**.
- If a store is still reviewing an earlier version, the new one is not submitted.
  Re-run that store's job when the review is finished, or run the workflow by hand
  with **publish** and that store picked. The two stores can be on different versions.
- To upload by hand instead, zip the contents of `dist-extension/` with
  `manifest.json` at the top level, or download the `extension` artifact of the run.

### Store keys

In GitHub, Settings > Environments > `extension-stores`, with *Deployment branches*
limited to `main`, as **environment secrets**:

| Secret | Where it comes from |
|---|---|
| `CHROME_PUBLISHER_ID` | Chrome dashboard > Publisher > Settings |
| `CHROME_SERVICE_ACCOUNT_KEY` | The whole `.json` key file of a Google Cloud service account, in a project with the Chrome Web Store API enabled. Its email address is added in the Chrome dashboard > Account. Chrome allows one service account per publisher, so DailyWins uses the same one |
| `EDGE_PRODUCT_ID` | Partner Center > Microsoft Edge > Overview > SpendLess > *Product ID* |
| `EDGE_CLIENT_ID`, `EDGE_API_KEY` | Partner Center > Microsoft Edge > Publish API. **The key expires** on the date shown there; create a new one and replace the secret. DailyWins can use the same pair |

After adding or replacing a key, run the workflow by hand with **check keys**. It
changes nothing in the stores.

## Google sign-in needs the extension's address

Google sign-in returns to `https://<extension id>.chromiumapp.org/`. Each store
gives the extension its own ID when the first draft is uploaded, and an unpacked
copy has another one. Add the exact address of each to Supabase →
Authentication → URL Configuration → Redirect URLs. Don't add a wildcard for
`chromiumapp.org`: it would let any extension receive sign-ins. Email sign-in
works without this.

## If the Supabase keys change

The public key is inside the published package; publishing takes it from the GitHub
`production` environment, as the app's deploy does. Ship an extension version with
the new key and give people a few days to receive it before turning the old key
off, or installed copies stop working.
