# ALAGA architecture

## Files
- `index.html` — the whole app: CSS in one `<style>`, then the JS in two `<script>` blocks (ES5: `var`, `function`, no arrow functions, no modules).
- `sw.js`, `manifest.webmanifest` — offline/installable PWA.
- `firestore.rules` — Firestore security rules (copy-pasted into the console by the owner); `tests/rules/` tests them in the emulator.
- `tests/suite.js`, `tests/lib.js`, `tests/cloud.js` — Playwright end-to-end tests with a fake in-memory cloud.
- `DEPLOY.md` — the owner's step-by-step deploy guide (GitHub merge → Vercel; Firebase project `alaga-hinunangan-f905e`).

## Data (localStorage `DB`, `blankDB()`)
- Session `S` = `{role:'farmer', farmerId}` or `{role:'admin'}`. `scopeId()` is the farm being viewed (null = Admin viewing all). `mine(arr)` = active records in scope. `canEditFarm()` is false for Admin with no farm picked.
- Herd collections (arrays, synced as documents `farms/{fid}/<col>/{id}`; `SYNC_COLS = ['sows','breedings','litters','batches','health']`):
  - sow `{id:uid('s'), farmerId, active, created, tag, breed, birth, parity, source, notes, out?, fromBatch?}`
  - breeding `{id, farmerId, sowId, serviceDate, method, boar, result:'pregnant'|'not-pregnant'|'aborted'|'farrowed', active}`
  - litter `{id:uid('L'), farmerId, sowId, breedingId, farrowDate, alive, still, mummy, birthKg, weanDate, weanCount, weanKg, notes, active, out?:[…]}`
  - batch `{id:uid('B'), farmerId, name, start, head, headStart, startKg, adg, curKg, curKgDate, feedKg, pigletPrice, src:'own'|'', litterId?, sales:[{id,date,head,kg,price,buyer}], exp:[…], out?:[…], evN, notes, active}`
- Per-farm maps synced item by item inside `farms/{fid}/state/main`:
  - `DB.ledger[fid][id]` (key prefix `l:`) — money records, rebuilt on load by `cleanLedger(v, id, fid)` from a fixed field list. Add any new ledger field to `cleanLedger` or it is dropped.
  - `DB.sched` (`s:`), `DB.calc` (`c:`, calculator sheets), `DB.biosec` (`b:`), task ticks (`t:`).
  - Write with the module's put function (`ledgerPut(fid,e)`, `ledgerDel(fid,id)`), which calls `markPending(fid, key)`; `pendingValue`, `applyState` and `cloudPush` each need a branch for any new prefix.
- `DB.tasks` — auto tasks built by `syncAutoTasks()` (keys `br:`, `li:`, `pw:`, `ba:`, `bf:`, `bm:`) plus farm activities; `DB.history` via `logH(fid, what, detail)`.

## Sync
- `saveDB()` writes localStorage, the shadow copy and schedules `cloudPushSoon()`.
- Pull is a 3-way merge against the shadow (the last cloud copy): `merge3` field by field, `mergeList` for arrays of `{id}` objects; if both phones changed a plain field, the newer `updated` wins. So: lists that may grow on two phones → arrays of id'd objects; scalar state → plain fields; removal → `null`, not `delete`.
- `rerenderSoon()` re-renders after remote data arrives, waiting for blur if an input in the tab is focused.
- Batch head counts across phones: `batchEvents(B)` counts every way pigs left; `B.evN` stores how many the stored `B.head` already reflects; `reconcileHeads()` subtracts the difference. Pattern for a change: `headBase(B); …mutate list…; B.head -= n; headMark(B);`

## Firestore rules
`state/main` may only contain the fields in `stateFields()` (`farmerId, updated, taskDone, biosec, ledger, sched, calc`). Adding a new top-level field there means editing `firestore.rules`, running `tests/rules` in the emulator, and telling the owner to republish the rules **before** merging. New fields inside herd docs or inside ledger entries need no rule change.

## UI helpers worth reusing
`openModal/closeModal/mval/merr/confirmBox(title, html, okLabel, cb)` (tests confirm with `_runConfirm(null)`), `toast(msg,kind,ms)`, `sel(list,cur)`, `stat(n,label)`, `kpi(val,label,ok,hint)`, `php(n,dec)`, `f1`, `sum(arr,fn)`, `fmtShort/fmtDate/addDays/daysBetween/todayStr`, `uid(prefix)`, `showTab(id)`, `adminScopeBar()`, `getSow/getLitter/getBatch/getBreeding`, `sowBreedings/sowLitters`, `estWeight(B)`, `econPrefs()/setEconPref(k,v)`.
CSS: `.card .note(.blue/.red) .badge.b-green/b-blue/b-grey/b-red .btn(.sm/.xs/.tag/.sec/.ghost) .grid.g2/g3/g4 .f2 .field .hint .err .tiny .muted .mono`. Add new CSS just before `</style>`.
