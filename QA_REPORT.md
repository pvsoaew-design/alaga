# ALAGA — QA report (Dec 2, 2026)

Scope: data storage, security, multi-device use, data accuracy, front-end design.
Method: full code read of `index.html`, a read-only probe of the live Firestore
rules, and 25 automated end-to-end tests (`tests/suite.js`) running the real app in
Chromium against a simulated shared cloud with several phones.

| | Before | After this branch |
|---|---|---|
| Tests passing | 8 / 25 | 29 / 30 (5 new tests for Pagsusuri and Kalusugan) |

## Multi-device (the biggest risk — data was silently lost)

| Test | Before | After |
|---|---|---|
| Edit on one phone reaches the other | pass | pass |
| Two phones tick different tasks at the same time | **one tick lost** | pass |
| Phone A adds an expense while phone B records a sale (same batch) | **expense lost on B; phones stay out of sync** | pass |
| Ticks/biosecurity made while the app opened with no signal | **wiped by the cloud copy on the next sync** | pass |
| After one failed upload, phone re-uploaded *everything* as "newest" | **overwrote another phone's newer edit** | pass |
| Number typed as `+63 9…` on a second phone | **"wrong PIN"** | pass |
| Reopening the app | **had to log in every time** | stays logged in |

Fix: the sync engine now remembers the last cloud copy it saw (saved on the phone),
does a 3-way merge (only cloud changed → take it; only phone changed → keep and
upload; both → merge field by field, expenses/sales item by item), waits for the
first download before uploading, and syncs task ticks/biosecurity per item.

## Security

Live Firestore rules: anonymous reads of `farms`, `logins`, `admins`, `resets` and
collection-group queries are correctly **denied**. `logins/{number}` answers
anonymous single-doc lookups (by design), so anyone can check whether a number is
registered.

| Finding | Severity | Status |
|---|---|---|
| Stored XSS: a farm/record ID from the cloud was put unescaped into `onclick`; any registered farmer could run script in the Admin's browser | High | **Fixed** (IDs validated on download and on restore) |
| PIN + recovery answer stored in plain text in localStorage | High | **Fixed** (PBKDF2 hash; old PINs converted on next log in) |
| Editing sessionStorage opened another farmer's data on a shared phone | Medium | **Fixed** (session checked against the signed-in cloud account) |
| Log out left the farmer's data (and PIN) on a shared phone | Medium | **Fixed** when everything is already in the cloud |
| Farmer password = `ALAGA-<mobile>-<4–6 digit PIN>`; email derivable from the number | High | **Open** — see recommendations |
| No proof of phone ownership at sign-up (someone can register your number first) | Medium | **Open** |
| Old PIN still works offline on a phone that had it, after an Admin reset | Low | Open (by design) |

Not tested: rules for *authenticated* users (needs a test account in the live
project). `firestore.rules` and `DEPLOY.md` are referenced by the app but not in the repo.

## Data accuracy

Correct: date math (month ends, leap years), 114-day gestation, sow schedule
(d18/39/42/100/107/112/114), piglet schedule (iron d2 … deworm d60), ADG, FCR,
break-even, profit, PSY.

| Finding | Status |
|---|---|
| Dashboard "Buntis" counted a sow served *today* as pregnant | **Fixed** (confirmed, or past day 21 with no return to heat) |
| Overdue sow badge showed `Buntis · D--3` | **Fixed** (`3 araw lampas`) |
| Deleting a mistaken farrowing kept parity +1 | **Fixed** (parity and service restored) |
| Weanlings under 18 kg get the 18 kg ration (0.9 kg/day for a 7 kg pig) | **Open** — needs the ITCPH nursery table; not guessed |

## Front end

- Premium layer: gradient top bar, live sync dot, glass bottom bar with icons,
  page transitions, staggered cards, bottom-sheet forms with open/close animation,
  toasts moved to the top (they used to cover the Save button), tick animation +
  light vibration, refined inputs/buttons. Same brand colours; honours
  "reduce motion".
- Syncs from another phone no longer wipe what you are typing (calculator, restore file).
- Admin with 80 farms / 10,880 tasks: refresh ~1.45 s → ~0.15–0.2 s.
- Installable app + offline start (manifest, icons, service worker). Before, the
  page could not open at all with no signal.

## Pagsusuri (analysis) — added Dec 3, 2026

Based on the owner's *HOG PRODUCTION ASSUMPTION* workbook (FS for SOW, FS_Fattening, FS_for Marketing).

- **Farm ledger.** The owner records actual spending: feed (bags × price per bag, kg per bag),
  electricity, water, labour, transport, medicine, essentials and other. Each entry is for the sow unit,
  the fattening unit, one batch, or the whole farm (split by feed use). Income: piglet sales, culled
  breeders, other. Capital: pens/buildings, equipment and bought breeders become depreciation
  (value − end value) ÷ years, as in the workbook.
- **ADG and FCR are automatic.** Feed bought for a batch through the ledger counts toward that batch's FCR
  and break-even. Shared power, water, labour and pen depreciation are spread over the batches by head-days.
- **Statements in the workbook's layout:** cost per piglet, SRP = cost × (1 + ROI), income per piglet,
  per sow per cycle/year/month; cost per kg live weight, income per kg, per head, per batch and per month;
  sell live vs. slaughter and sell pork (recovery %, pork price, offal, slaughter fee).
- **Charts:** production flow (sows → served → farrowed → born alive → weaned → fattening → sold, with
  losses at each step), monthly cost vs. income (hover/tap for values, table view), ranked cost structure.
- **Advice:** short, numbered steps sorted by urgency (losses, FCR, ADG, mortality, piglet price, PSY,
  pre-wean deaths, feed and medicine share vs. the workbook's 60–71% and 5%).
- Ledger entries sync between phones item by item (same path as task ticks), survive backup/restore,
  and are in the Ulat tab as a CSV report.
- Check against the workbook: the FS for SOW example gives ₱3,314.25 per piglet in the app vs.
  ₱3,312.20 in the workbook. The gap is depreciation counted per day (183 days) instead of exactly half a year.

## Kalusugan (health) — added Dec 3, 2026

- 28 common swine diseases in the Philippine setting (ASF, hog cholera, PED, PRRS, PCV2, swine flu,
  Japanese encephalitis, parvovirus, FMD, E. coli scours, clostridial, greasy pig, edema disease,
  *Strep suis*, Glässer's, pneumonia, APP, erysipelas, dysentery, leptospirosis, MMA, worms,
  coccidiosis, mange, anemia, crushing, heat stress, abscess). Sources: ITCPH, BAI/DA, and peer-reviewed
  Philippine studies (listed in the app).
- Filter by age (piglet, weaner, grower/finisher, sow/boar) and by type (virus, bacteria, parasite, management).
- Symptom check now asks the age and ranks diseases of that age first; ASF/hog cholera/FMD red flags say
  "report now". Advice after the check is short numbered steps: what to do now, what not to do, when to call
  the vet. No drug doses are given.

## Itala ang gastos + own schedule — added Dec 3, 2026

- One expense form ("Itala ang gastos"). The owner picks where the cost goes, then what it is:
  - **Palakihin** (a fattening batch): feed, bought piglets, biologics, deaths. Feed is one total per
    cycle (all bags and the total paid, not split into starter/grower/finisher); price per bag and per kg
    are worked out for the owner.
  - Every box has a short guide under it saying what to enter.
  - **Buwanang gastos** (monthly, whole farm): labor, electricity, water, transport, biologics, other supplies.
    Saved under the month and shared across the whole farm.
  - **Inahin at biik**: feed, biologics, other.
  - Building and equipment depreciation stays a whole-farm asset entry.
- Deaths: the owner enters heads and an optional disposal cost. The batch head count goes down. The report shows
  the "lost investment" (cost so far ÷ starting heads × dead) as information only. It is already inside the
  costs, so it is not counted twice.
- Bought piglets entered in the form replace the batch's piglet price, so piglets are not counted twice.
- Sync fix: a death on one phone and a sale on another phone for the same batch now both lower the head count.
  This is tested.
- **Iskedyul ng babuyan** (from Gawain, Gabay or Biik). The owner can:
  - change the day of each built-in activity (e.g. weaning on day 30, iron on day 2);
  - turn activities off;
  - add their own activities to sow, piglet, fattening or whole-farm schedules, with an optional repeat
    every N days.
  Heat checks and farrowing are locked. The nursery move follows the weaning day. Reminders update on all phones.
- **Firestore rules:** `farms/{id}/state/main` must allow the `sched` field as well as `ledger`.

## Simpler Pagsusuri + expense bugs — added Dec 3, 2026

- **Bug fixed — same figure in Kuryente and other costs:** switching the cost type carried the typed amount into
  the next type, so it was saved again. Monthly costs are now one screen with a separate box for each item
  (Sahod, Kuryente, Tubig, Transportasyon, Biologics, Iba pa). Each box shows what is already recorded for that
  month. On the other cost screens, amounts are cleared when the type changes. This is tested.
- **Bug fixed — feed counted twice:** when feed was entered as one total for the cycle, the app still added the
  feed for the rest of the cycle on top. Feed already bought now counts toward what is still needed.
- **Pagsusuri is simpler.** No ADG, FCR, PSY, ROI, SRP, break-even or depreciation words anywhere a farmer sees.
  The page shows:
  - total cost, total sales, and profit or loss;
  - two calculations, *Palakihin* and *Inahin at biik*: costs → sales → profit/loss → per pig (cost per kg,
    price for the wanted profit) or per piglet, plus a "Sa madaling salita" sentence;
  - advice, monthly chart, where the money goes, the expense list, and each batch.
  The planner, herd-productivity table, flow chart and "live vs. pork" section were removed. The batch form no
  longer asks for a growth target.
- When no weaning is recorded, the cost per piglet uses the number of piglets sold.

## Recommendations (not done)

1. Make PINs harder to guess: require 6 digits, enable Firebase App Check, and
   restrict the API key to your domain in Google Cloud console — or move to
   Firebase phone (SMS) sign-in, which also proves number ownership.
2. Commit `firestore.rules` to the repo and test them with the Firebase emulator.
3. Get the ITCPH nursery feeding table for pigs under 18 kg.
