# ALAGA — QA report (Dec 2, 2026)

Scope: data storage, security, multi-device use, data accuracy, front-end design.
Method: full code read of `index.html`, a read-only probe of the live Firestore
rules, and 25 automated end-to-end tests (`tests/suite.js`) running the real app in
Chromium against a simulated shared cloud with several phones.

| | Before | After this branch |
|---|---|---|
| Tests passing | 8 / 25 | 24 / 25 |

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

## Recommendations (not done)

1. Make PINs harder to guess: require 6 digits, enable Firebase App Check, and
   restrict the API key to your domain in Google Cloud console — or move to
   Firebase phone (SMS) sign-in, which also proves number ownership.
2. Commit `firestore.rules` to the repo and test them with the Firebase emulator.
3. Get the ITCPH nursery feeding table for pigs under 18 kg.
