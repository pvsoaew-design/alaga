# Paano i-deploy ang ALAGA (How to deploy ALAGA)

ALAGA is one web page (`index.html`) plus a few files. It needs no build.
The data lives in Firebase project **alaga-hinunangan-f905e**.

Do the steps in this order.

---

## 1. Publish the Firestore rules (do this first)

The rules decide who may read and write the cloud data. The app's new
Pagsusuri calculator saves a field named `calc`; these rules allow it.

1. Open https://console.firebase.google.com and choose **alaga-hinunangan-f905e**.
2. Go to **Build → Firestore Database → Rules** (tab at the top).
3. **Keep a copy of the old rules:** select everything in the editor, copy,
   and paste it into a note on your phone or computer. (The console also keeps
   a history on the left side of the Rules tab, so you can go back later.)
4. Delete everything in the editor.
5. Open [`firestore.rules`](firestore.rules) in this repo, tap **Raw**,
   select everything, copy, and paste it into the editor.
6. Tap **Publish**. Wait for "Rules published".

**If something stops working after publishing** (the sync badge shows
"Tinanggihan ng Firestore"): open the Rules tab, pick the previous version in
the history on the left, and tap **Restore** / publish it. Then send the
message shown in the app to whoever maintains ALAGA.

### What the rules allow

| Who | May |
|---|---|
| Anyone (not signed in) | look up **one** mobile number in `logins` (needed to log in). Nothing else. |
| A farmer | read and write **only their own** farm: profile, sows, breedings, litters, batches, health, and `state/main` (tasks, biosecurity, expenses, schedule, calculator). |
| A farmer whose PIN was reset | take back their farm only with the new PIN the Admin issued. |
| An Admin (has a document in `admins/{uid}`) | read every farm, edit any farm, reset PINs, delete farms. |

A farmer can never read another farm, list all numbers, read the reset
secrets, give their farm away, or bring back a farm the Admin deleted.

### Adding an Admin

Firebase console → **Authentication → Users**: copy the Admin's **User UID**.
Then **Firestore Database → Data → Start collection** `admins` →
Document ID = that UID → add any field, e.g. `name` = `Municipal Agriculturist` → Save.

---

## 2. Put the latest app into `main`

1. Open https://github.com/pvsoaew-design/alaga.
2. Tap **Pull requests → New pull request**, choose the branch with the
   changes (latest: `claude/herd-flow-simple-pagsusuri`) →
   **Create pull request** → **Merge pull request** → **Confirm merge**.

---

## 3. Put the site online (Vercel)

1. Go to https://vercel.com/new and sign in with GitHub.
2. Under **Import Git Repository**, choose **pvsoaew-design/alaga**
   (if it is missing: **Adjust GitHub App Permissions** and allow it).
3. Settings:
   - Project Name: `alaga`
   - Framework Preset: **Other**
   - Build Command: leave empty
   - Output Directory: leave empty
4. Tap **Deploy**. You get an address like `alaga.vercel.app`.

From now on, every merge into `main` updates the site by itself.

---

## 4. Allow the address in Firebase

1. Firebase console → **Authentication → Settings → Authorized domains →
   Add domain** → type the address without `https://`
   (for example `alaga.vercel.app`).
2. If the API key is limited to certain websites (Google Cloud console →
   **APIs & Services → Credentials** → the Browser key), add the address there too.

---

## 5. Check on a phone

1. Open the address, log in as a farmer.
2. **Pagsusuri** shows two options: **① Kita bawat cycle** and **② Talaan ng pera**.
   In ① change a price.
3. Wait for the badge at the top to show **NAKA-SYNC**.
4. Log in on a second phone: the same figures should be there.
5. Log in as Admin: the farm list and reports should load.

Phones that already installed ALAGA get the new version the next time they
open it with internet.

---

## For whoever changes the rules

Test before publishing: see [`tests/rules/README.md`](tests/rules/README.md)
(45 checks in the Firebase emulator). The app's own tests are in
[`tests/README.md`](tests/README.md).
