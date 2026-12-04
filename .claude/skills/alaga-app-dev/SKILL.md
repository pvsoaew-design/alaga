---
name: alaga-app-dev
description: How to add or change features in ALAGA, the Tagalog pig-farm records PWA (one index.html, vanilla ES5, localStorage plus Firebase sync, Playwright tests). Use this whenever work touches the ALAGA app or its tabs (Inahin, Biik, Palakihin, Kalusugan, Pagsusuri, Iskedyul, Reports), its herd records (sows, litters, fattening batches), the money records (gastos, benta, ledger, cash flow), the Pagsusuri profit calculator, Firestore rules or sync, even when the request is phrased only in farm terms like "add a cull option for sows", "move piglets to fattening", "show income per cycle" or "make Pagsusuri simpler".
---

# Working on ALAGA

ALAGA is used by small hog raisers on cheap Android phones, often offline, sometimes two phones on one farm, with a Municipal Agriculturist (Admin) looking across farms. Every change has to keep three things true: the farmer understands it at a glance, nothing is lost when two phones edit at once, and the money figures are right.

Read `references/architecture.md` before your first edit in a session: it lists the data model, the sync rules and the helpers you should reuse. Read `references/herd-and-money.md` when the work touches animals leaving or moving between tabs, the ledger, the Pagsusuri dashboard or the calculator. Read `references/testing.md` before writing tests.

## Workflow

1. **Find the code you will change.** `index.html` is ~8,000 lines; grep for the function (`grep -n "^function renderSows" index.html`) and read the whole function plus whatever it calls. Many features already exist under a name you would not guess (e.g. sales live in `B.sales`, deaths in the ledger as `cat:'dead'`).
2. **Design around the existing records.** Prefer new fields on existing records (sow, litter, batch, ledger entry) over new collections: new fields inside `farms/{id}/sows|litters|batches` docs and inside `state/main.ledger` need no Firestore rule change, while a new top-level field of `state/main` does (see the rules section in architecture.md). Lists that two phones may add to at once must be arrays of `{id, …}` objects so `mergeList` merges them item by item.
3. **Link herd events to money.** When an animal leaves (sold, culled, moved), update the herd record and write the money entry in the same save, link them (`ref` on the ledger entry, `lid` on the herd entry), and make the undo reverse both. Details and the established patterns are in herd-and-money.md.
4. **Write the UI in the house style**: string-built HTML, every user value through `esc()`, forms in `openModal(title, body, footer)` read with `mval()` and validated with `merr()`, then `saveDB(); closeModal(); refresh();` and a `toast()`. Hide edit buttons when `!canEditFarm()` (Admin viewing all farms). Write all farmer-facing text in plain Tagalog; keep English technical words (ADG, FCR, ROI, SRP, break-even, depreciation) out of the farmer's screens — a test checks this.
5. **Keep the reminders honest.** `syncAutoTasks()` rebuilds auto tasks from breedings, litters and batches on every `refresh()`. If your change ends an animal's story (sold, culled, all piglets gone), skip the tasks that fall after that date so the farmer is not nagged about pigs they no longer have.
6. **Test**: syntax-check, then run the related tests and the full suite (testing.md). Add tests for the new flow, including a second phone receiving the change.
7. **Look at it on a phone**: screenshot the changed tabs at 390 px wide with Playwright and read the images. Tables wider than the phone are the usual problem; use stacked rows instead.
8. **Commit and push** on a `claude/…` branch; tell the user which branch to merge and whether the Firestore rules must be republished.

## Things that have bitten before

- `refresh()` re-renders the whole tab. A sync from another phone calls `rerenderSoon()`, which waits for the focused input to blur; do not bypass it, or typing gets wiped.
- Head counts: change `B.head` only between `headBase(B)` and `headMark(B)`; any new way pigs leave a batch must also be counted in `batchEvents`/`batchGone`, `batchEcon`, `batchHeads`, `batchEnd`, `saveBatch` and `saveEconBase`, or the missing pigs show up as deaths.
- Pending-sync clearing compares by reference; when you store an edited object, store a fresh copy.
- Badges are CSS-uppercased: match their text in tests case-insensitively.
- Deleting a key does not sync as a delete through the 3-way merge; set the field to `null` instead.
- A record that should disappear from lists but keep its history gets `active:false` (that is how `mine()` and `farmBundle()` hide it) — never splice it out of `DB`.
