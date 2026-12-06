# Herd flow and money records

## Where animals go (built in Dec 2026; reuse these, don't rebuild)
| Tab | Action | Record change | Money |
|---|---|---|---|
| Inahin | `openCullForm(id)` → `saveCull` | `s.out = {type:'cull'|'sold'|'dead', date, kg, amt, why, note, lid, brIds}`, `s.active=false`, unfarrowed breedings `active=false` (ids kept in `brIds`) | ledger `{k:'inc', cat:'cull', unit:'sow', amt, head:1, kg, ref:s.id}` |
| | `undoCull(id)` | `s.out=null`, active again, breedings in `brIds` restored | ledger entry deleted |
| Biik | `openPigSell(id)` → `savePigSell` (only after weaning) | `L.out += {id, type:'sold', date, head, amt, kg, lid}` | ledger `{k:'inc', cat:'piglet', head, ref:L.id}` |
| | `openToFat(id)` → `saveToFat` | `L.out += {id, type:'fat', date, head, kg, val, bid, made}`; new batch `{src:'own', litterId, startKg, pigletPrice:val}` or heads added to an existing batch (weighted `startKg`) | none (own piglet value is an internal transfer handled by `farmFS`) |
| | `undoLitterOut(lid, oid)` | removes the entry; deactivates a batch it created, or takes the heads back | deletes the sale |
| Palakihin | `openSaleForm(id)` → `addSale(id, 1)` | `B.sales += …`, `B.head -= n` | counted by `farmFS` from `B.sales` |
| | `openToBreed(id)` → `saveToBreed` | new sows (parity 0, `fromBatch`), `B.out += {id, type:'breed', date, head, sowIds, kg, val}`, `B.head -= n` | none (not cash) |
| | `undoBreedOut(bid, oid)` | refused if a gilt already has a service or litter | |

Helpers: `litterLeft(L)` (weaned count, or alive before weaning, minus outs), `litterClosed(L)` (date the last piglet left, '' while any remain), `batchOut(B)`, `batchGone(B)` (sold + kept heads), `outSows(fid)`, `salvageStats(fid)` (actual sow sale values), `openSaleChooser()` (the "+ Benta" picker).

Rules that keep the numbers right:
- Pigs kept as breeders count in `batchEcon` like a sale (their kg, and their value as typed or kg × market price), never as dead.
- A ledger entry with `ref` pointing to a sow or litter is undone from that tab, so the money list shows a button to the tab instead of a delete ×.
- After an animal leaves, `syncAutoTasks` skips its later reminders (sow tasks after `s.out.date`, litter tasks after `litterClosed`, all tasks of a batch with no pigs left).

## Ledger (`DB.ledger[fid][id]`)
Fields: `{id, farmerId, k:'exp'|'inc'|'asset', date, cat, unit:'sow'|'fat'|'all', bid, feed, bags, kgBag, kg, head, amt, value, salvage, years, name, note, by, mo, ref}`.
- Expense categories `LX_CATS` (feed, piglet, vet, dead, elec, water, labor, trans, …); `cat:'dead'` with `bid` and `head` lowers the batch head count.
- Income `LX_INC`: `piglet`, `cull`, `other`. Assets `LX_ASSET` are depreciated by `assetDep`.
- The full expense/income form is `openLedgerForm(kind, opts)` / `saveLedger(kind)`.

## Pagsusuri (two options only — the owner asked for it to stay simple)
`anView()` is `'calc'` or `'money'` (old value `'ledger'` maps to money); `setAnView(v)`; `anViewBar(v)` draws the two big option buttons.
1. **① Kita bawat cycle** — the workbook calculator (`kw*` functions). A sheet is `{id, kind:'sow'|'fat', name, start, roi, cyc, sows, age, mem, r:[rows]}`; rows `{g:'sale'|'dir'|'feed'|'oth', k:'q'|'live'|'feed'|'pct'|'dep', …}`. Stored per farm in `DB.calc` (sync prefix `c:`). It must keep matching the owner's HOG PRODUCTION ASSUMPTION workbook: sow cycle ₱33,121.98 total, ₱3,312.20 per piglet, ₱3,809.03 at 15%, ₱828.05/month; fattener ₱159.86/kg, ₱15.64/month. Typing refreshes values in place (`kwRefresh`), never a full re-render.
2. **② Talaan ng pera** — `moneyDashHtml()`: period chips, "+ Gastos" / "+ Benta" / "+ Puhunan", money in / out / net (`farmFS(fid, from, to, P)` → `R.tr, R.tc, R.net`), sales by source (`R.sow.rev.piglet`, `R.fat.rev.sales`, `R.sow.rev.cull`, other), `monthChart(R)`, farm performance (`herdStats`, `sowMetrics`, `fatMetrics`, `batchEcon`), `costRank(R)`, `txListHtml` (stacked rows, fits 360 px), and `farmBenchmark` for Admin.
Keep both options free of technical words and avoid long statements; the owner removed the old full financial statements because farmers found them confusing.
