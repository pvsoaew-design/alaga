# Testing ALAGA

## Quick checks
```bash
# syntax of the app's JS
python3 -c "import re;s=open('index.html').read();open('/tmp/app.js','w').write('\n'.join(re.findall(r'<script>(.*?)</script>',s,re.S)))" && node --check /tmp/app.js
node tests/suite.js "herd"        # tests whose name or area contains the word
node tests/suite.js               # everything (~10 min)
```
Playwright and Chromium are preinstalled in Claude cloud sessions; elsewhere `npm i -D playwright && npx playwright install chromium`.
Known failure on main: "Feed ration for light weanlings (7 kg)". Everything else should pass.

## Writing a test (tests/suite.js)
```js
test('Herd flow', 'What the farmer can do, in words', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '0917000XXXX', pin: '1234' });   // unique mobile per test
  await modal(A.page, () => openSowForm(), { '#swTag': 'S-01' }, () => saveSow(null));
  await waitSync(A.page);
  const B = await E.open('B'); await login(B.page, '0917000XXXX', '1234'); await waitSync(B.page);
  const r = await A.page.evaluate(() => { /* call the real UI functions, fill inputs by id, save */ return {...}; });
  await waitSync(A.page, 3500);
  const b = await B.page.evaluate(() => ({ /* what phone B sees */ }));
  rec('Herd flow', 'What the farmer can do, in words', /* all checks */ ok && !A.page.errors.length, `A ${JSON.stringify(r)} · B ${JSON.stringify(b)}`);
});
```
- Put the evidence in the detail string; failures are then readable without rerunning.
- Check `page.errors` (uncaught JS errors) in every test.
- Seed data either through the real forms or by pushing records into `DB` then `saveDB(); refresh();`.
- Confirm dialogs: call the function, then `_runConfirm(null)`.
- Check the screen text (`document.getElementById('tab-…').innerText`) for words the farmer should and should not see; badges are uppercase in innerText.

## Firestore rules (only when firestore.rules changes)
```bash
cd tests/rules && npx firebase emulators:exec --only firestore --project alaga-rules-test "node rules.test.mjs"
```
Needs Java and firebase-tools; see tests/rules/README.md.

## Phone screenshots
Use `setup()/signup()` from tests/lib.js, `E.open('A', { viewport: { width: 390, height: 844 } })`, seed data, `showTab(...)`, then `page.screenshot({ fullPage: true })`. Look at every changed tab; nothing should be cut off on the right.
