// ALAGA test suite. Usage: node suite.js [filter]
const { setup, signup, login, modal, waitSync, sleep, pill } = require('./lib');
const R = [];
function rec(area, name, pass, detail) {
  R.push({ area, name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  [${area}] ${name}${detail ? '  — ' + detail : ''}`);
}
const only = process.argv[2];
const T = [];
const test = (area, name, fn) => T.push({ area, name, fn });

/* helper: a farmer with a sow + an active service (so auto tasks exist) */
async function farmWithSow(page, svcDaysAgo = 20) {
  await modal(page, () => openSowForm(), { '#swTag': 'S-01' }, () => saveSow(null));
  await page.evaluate((d) => { openBreedForm(); document.getElementById('brSvc').value = addDays(todayStr(), -d); saveBreeding(null); }, svcDaysAgo);
}

/* ======================== MULTI-DEVICE ======================== */
test('Multi-device', 'Edit on phone B reaches phone A (and back)', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000001', pin: '1234' });
  await farmWithSow(A.page); await waitSync(A.page);
  const B = await E.open('B'); await login(B.page, '09170000001', '1234'); await waitSync(B.page);
  await B.page.evaluate(() => { var s = mine(DB.sows)[0]; openSowForm(s.id); document.getElementById('swNotes').value = 'from B'; saveSow(s.id); });
  await waitSync(B.page, 3500);
  const a = await A.page.evaluate(() => mine(DB.sows)[0].notes);
  await A.page.evaluate(() => { var s = mine(DB.sows)[0]; openSowForm(s.id); document.getElementById('swNotes').value = 'from A'; saveSow(s.id); });
  await waitSync(A.page, 3500);
  const b = await B.page.evaluate(() => mine(DB.sows)[0].notes);
  rec('Multi-device', 'Edit on phone B reaches phone A (and back)', a === 'from B' && b === 'from A', `A sees "${a}", B sees "${b}"`);
});

test('Multi-device', 'Two phones tick different tasks at the same time', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000002', pin: '1234' });
  await farmWithSow(A.page, 20); await waitSync(A.page);
  const B = await E.open('B'); await login(B.page, '09170000002', '1234'); await waitSync(B.page);
  const keys = await A.page.evaluate(() => myTasks().filter((t) => !t.done).slice(0, 2).map((t) => t.autoKey));
  // both phones tap within the same second
  await Promise.all([
    A.page.evaluate((k) => toggleTask(taskByKey(k).id), keys[0]),
    B.page.evaluate((k) => toggleTask(taskByKey(k).id), keys[1]),
  ]);
  await sleep(5000);
  const st = (p) => p.evaluate((ks) => ks.map((k) => !!taskByKey(k).done), keys);
  const a = await st(A.page), b = await st(B.page);
  const ok = a.every(Boolean) && b.every(Boolean);
  rec('Multi-device', 'Two phones tick different tasks at the same time', ok, `phone A sees [${a}], phone B sees [${b}] (expected both true)`);
});

test('Multi-device', 'Phone A adds an expense while phone B records a sale (same batch)', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000003', pin: '1234' });
  await modal(A.page, () => openBatchForm(), { '#baName': 'Batch 1', '#baHead': 10, '#baKg': 20 }, () => saveBatch(null));
  await waitSync(A.page);
  const B = await E.open('B'); await login(B.page, '09170000003', '1234'); await waitSync(B.page);
  const id = await A.page.evaluate(() => mine(DB.batches)[0].id);
  await Promise.all([
    A.page.evaluate((id) => { openLedgerForm('exp', { w: 'fat', cat: 'vet', bid: id }); document.getElementById('lxAmt').value = '5000'; saveLedger('exp'); }, id),
    B.page.evaluate((id) => { openEcon(id); document.getElementById('slHead').value = '2'; document.getElementById('slKg').value = '180';
      document.getElementById('slPrice').value = '200'; addSale(id); closeModal(); }, id),
  ]);
  await sleep(5000);
  const look = (p) => p.evaluate((id) => { var B = getBatch(id); return { exp: ledgerAll(B.farmerId).filter((e) => e.bid === id).length, sales: (B.sales || []).length, head: B.head }; }, id);
  const a = await look(A.page), b = await look(B.page);
  const ok = a.exp === 1 && a.sales === 1 && b.exp === 1 && b.sales === 1 && a.head === 8 && b.head === 8;
  rec('Multi-device', 'Phone A adds an expense while phone B records a sale (same batch)', ok, `A ${JSON.stringify(a)}  B ${JSON.stringify(b)} (expected exp:1 sales:1 head:8)`);
});

test('Multi-device', 'Task ticks made while the app opened without internet survive the next sync', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000004', pin: '1234' });
  await farmWithSow(A.page, 20); await waitSync(A.page);
  // tick one task online so the cloud has a state doc
  const keys = await A.page.evaluate(() => myTasks().filter((t) => !t.done).slice(0, 3).map((t) => t.autoKey));
  await A.page.evaluate((k) => toggleTask(taskByKey(k).id), keys[0]); await waitSync(A.page);
  // next day: no signal, the Firebase SDK cannot load; farmer ticks two more tasks + a biosecurity item
  E.cloud.faults.A = { sdkBlocked: true };
  await A.page.reload(); await sleep(1500);
  await A.page.evaluate((ks) => { toggleTask(taskByKey(ks[1]).id); toggleTask(taskByKey(ks[2]).id); setBiosec('fence', true); }, keys);
  const before = await A.page.evaluate((ks) => ks.map((k) => !!taskByKey(k).done), keys);
  // signal comes back, app reopened
  E.cloud.faults.A = {};
  await A.page.reload(); await sleep(5000);
  const after = await A.page.evaluate((ks) => ks.map((k) => !!taskByKey(k).done), keys);
  const fence = await A.page.evaluate(() => !!(DB.biosec[S.farmerId] || {}).fence);
  const ok = after.every(Boolean) && fence;
  rec('Multi-device', 'Task ticks made while the app opened without internet survive the next sync', ok,
    `offline: [${before}] → after sync: [${after}], biosecurity tick kept: ${fence}`);
});

test('Multi-device', 'One failed upload does not make the phone overwrite newer edits', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000006', pin: '1234' });
  await farmWithSow(A.page); await waitSync(A.page);
  const B = await E.open('B'); await login(B.page, '09170000006', '1234'); await waitSync(B.page);
  // A's next upload fails (e.g. permission error / quota) and its listeners stall for a few seconds (bad signal)
  E.cloud.faults.A = { failWrites: 1 };
  await A.page.evaluate(() => setBiosec('fence', true)); await sleep(2500);
  E.cloud.faults.A = { offline: true };                  // A misses B's next edit
  await B.page.evaluate(() => { var s = mine(DB.sows)[0]; openSowForm(s.id); document.getElementById('swNotes').value = 'B edit'; saveSow(s.id); });
  await waitSync(B.page, 2500);
  E.cloud.faults.A = {};                                 // A back; farmer taps something unrelated
  await A.page.evaluate(() => { cloudPush(); });
  await sleep(6000);
  const cloud = [...E.cloud.docs.entries()].find(([p]) => p.includes('/sows/'))[1].notes;
  const b = await B.page.evaluate(() => mine(DB.sows)[0].notes);
  rec('Multi-device', 'One failed upload does not make the phone overwrite newer edits', cloud === 'B edit' && b === 'B edit',
    `cloud now has notes="${cloud}", phone B shows "${b}" (expected "B edit")`);
});

test('Multi-device', 'Same number typed as +63… on a second phone finds the account', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000007', pin: '1234' });
  await waitSync(A.page);
  const B = await E.open('B');
  await B.page.evaluate(() => showPane('paneFarmerIn'));
  await B.page.fill('#liMobile', '+639170000007'); await B.page.fill('#liPin', '1234');
  await B.page.click('#paneFarmerIn button.btn.wide.mt'); await sleep(3000);
  const inApp = await B.page.$eval('#appView', (e) => !e.classList.contains('hide'));
  const err = await B.page.$eval('#liErr', (e) => e.textContent);
  rec('Multi-device', 'Same number typed as +63… on a second phone finds the account', inApp, inApp ? '' : `login refused: "${err}"`);
});

test('Multi-device', 'Closing and reopening the app keeps the farmer logged in', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000008', pin: '1234' }); await waitSync(A.page);
  const p2 = await A.ctx.newPage(); await p2.goto(E.url); await sleep(1500);   // new tab = reopened app
  const inApp = await p2.$eval('#appView', (e) => !e.classList.contains('hide'));
  const fbUser = await p2.evaluate(() => !!localStorage.getItem('__fakeauth') && localStorage.getItem('__fakeauth') !== 'null');
  rec('Multi-device', 'Closing and reopening the app keeps the farmer logged in', inApp,
    inApp ? '' : `login screen shown again (session is per-tab), while the cloud account is still signed in: ${fbUser}`);
});

test('Multi-device', 'Phone A records a death while phone B records a sale (same batch)', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000046', pin: '1234' });
  await modal(A.page, () => openBatchForm(), { '#baName': 'Batch 1', '#baHead': 10, '#baKg': 20 }, () => saveBatch(null));
  await waitSync(A.page);
  const B = await E.open('B'); await login(B.page, '09170000046', '1234'); await waitSync(B.page);
  const id = await A.page.evaluate(() => mine(DB.batches)[0].id);
  await Promise.all([
    A.page.evaluate((id) => { openLedgerForm('exp', { w: 'fat', cat: 'dead', bid: id }); document.getElementById('lxHead').value = '1'; saveLedger('exp'); }, id),
    B.page.evaluate((id) => { openEcon(id); document.getElementById('slHead').value = '2'; document.getElementById('slKg').value = '180';
      document.getElementById('slPrice').value = '200'; addSale(id); closeModal(); }, id),
  ]);
  await sleep(5000);
  const look = (p) => p.evaluate((id) => { var B = getBatch(id); return { head: B.head, headStart: B.headStart, sales: (B.sales || []).length }; }, id);
  const a = await look(A.page), b = await look(B.page);
  rec('Multi-device', 'Phone A records a death while phone B records a sale (same batch)', a.head === 7 && b.head === 7 && a.headStart === 10,
    `A ${JSON.stringify(a)}  B ${JSON.stringify(b)} (expected head 7 of 10)`);
});

/* ======================== SECURITY ======================== */
test('Security', 'Farm/record IDs from the cloud cannot inject script into the Admin screen', async (E) => {
  // one farmer writes a farm doc whose ID is HTML; the admin opens the farmer list
  const evil = 'x"><img src=x onerror="window.__pwned=1">';
  E.cloud.docs.set('farms/' + evil, { id: evil, name: 'N', farm: 'F', mobile: '09999999999', uid: 'u999', created: '2026-01-01', updated: '2026-01-01T00:00:00Z' });
  E.cloud.users.set('admin@x.ph', { pass: 'secret123', uid: 'uadmin' });
  E.cloud.docs.set('admins/uadmin', { ok: true });
  const AD = await E.open('ADMIN', { viewport: { width: 1200, height: 900 } });
  await AD.page.evaluate(() => setLoginMode('admin'));
  await AD.page.fill('#adEmail', 'admin@x.ph'); await AD.page.fill('#adCode', 'secret123');
  await AD.page.click('#adBtn'); await AD.page.waitForSelector('#appView:not(.hide)');
  await sleep(2500);
  await AD.page.evaluate(() => showTab('farmers')); await sleep(800);
  const pwned = await AD.page.evaluate(() => !!window.__pwned);
  rec('Security', 'Farm/record IDs from the cloud cannot inject script into the Admin screen', !pwned,
    pwned ? 'injected <img onerror> ran in the Admin browser (stored XSS)' : '');
});

test('Security', 'PIN and recovery answer are not stored in readable form on the phone', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000010', pin: '4321' });
  const f = await A.page.evaluate(() => JSON.parse(localStorage.getItem('alaga_db_v1')).farmers[0]);
  rec('Security', 'PIN and recovery answer are not stored in readable form on the phone', !(f.pin === '4321'),
    `localStorage alaga_db_v1 → farmers[0].pin = "${f.pin}", a = "${f.a}"`);
});

test('Security', 'Editing sessionStorage cannot open another farmer\'s records', async (E) => {
  const A = await E.open('A');
  await signup(A.page, { mobile: '09170000011', pin: '1111', farm: 'Farm One' });
  await modal(A.page, () => openSowForm(), { '#swTag': 'SECRET-SOW' }, () => saveSow(null));
  const f1 = await A.page.evaluate(() => S.farmerId);
  await A.page.evaluate(() => doLogout());
  await signup(A.page, { mobile: '09170000012', pin: '2222', farm: 'Farm Two' });   // 2nd farmer on the same phone
  await A.page.evaluate((id) => sessionStorage.setItem('alaga_session_v1', JSON.stringify({ role: 'farmer', farmerId: id })), f1);
  await A.page.reload(); await sleep(1200);
  const seen = await A.page.evaluate(() => (document.getElementById('appView').classList.contains('hide') ? [] : mine(DB.sows).map((s) => s.tag)));
  rec('Security', 'Editing sessionStorage cannot open another farmer\'s records', !seen.includes('SECRET-SOW'),
    seen.length ? `second farmer sees first farmer's sows without a PIN: ${seen}` : '');
});

test('Security', 'Log out removes the other farmer\'s data from a shared phone', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000013', pin: '1111' });
  await modal(A.page, () => openSowForm(), { '#swTag': 'S-01' }, () => saveSow(null));
  await waitSync(A.page, 3000);
  await A.page.evaluate(() => doLogout());
  const n = await A.page.evaluate(() => JSON.parse(localStorage.getItem('alaga_db_v1')).farmers.length);
  rec('Security', 'Log out removes the other farmer\'s data from a shared phone', n === 0, `${n} farmer profile(s) incl. PIN left in localStorage after log out`);
});

/* ======================== DATA ACCURACY ======================== */
test('Data accuracy', 'Date math (month ends, leap year, 114-day gestation)', async (E) => {
  const A = await E.open('A');
  const r = await A.page.evaluate(() => [addDays('2024-02-28', 1), addDays('2025-12-31', 1), addDays('2026-01-01', 114), daysBetween('2026-03-01', '2026-02-27'), addDays('2026-01-31', 30)]);
  const want = ['2024-02-29', '2026-01-01', '2026-04-25', -2, '2026-03-02'];
  rec('Data accuracy', 'Date math (month ends, leap year, 114-day gestation)', JSON.stringify(r) === JSON.stringify(want), JSON.stringify(r));
});

test('Data accuracy', 'Sow/piglet/fattener schedules land on the right days', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000020', pin: '1234' });
  await modal(A.page, () => openSowForm(), { '#swTag': 'S-01' }, () => saveSow(null));
  await A.page.evaluate(() => { openBreedForm(); document.getElementById('brSvc').value = '2026-01-01'; saveBreeding(null); });
  const sow = await A.page.evaluate(() => myTasks().filter((t) => t.ref === 'sow').map((t) => [t.cat, daysBetween('2026-01-01', t.due)]));
  const want = [['heat', 18], ['heat', 39], ['preg', 42], ['prep', 100], ['move', 107], ['watch', 112], ['farrow', 114]];
  rec('Data accuracy', 'Sow schedule offsets from service date', JSON.stringify(sow) === JSON.stringify(want), JSON.stringify(sow));
  await A.page.evaluate(() => { openLitterForm(); document.getElementById('liDate').value = '2026-04-25'; document.getElementById('liAlive').value = '11'; saveLitter(null); });
  const pig = await A.page.evaluate(() => myTasks().filter((t) => t.ref === 'litter').map((t) => daysBetween('2026-04-25', t.due)));
  rec('Data accuracy', 'Piglet schedule (iron d2, creep d4, castrate d7, wean d28 …)', JSON.stringify(pig) === '[0,2,4,7,14,28,31,45,60]', JSON.stringify(pig));
  const par = await A.page.evaluate(() => mine(DB.sows)[0].parity);
  rec('Data accuracy', 'Recording a farrowing raises parity by one', par === 1, 'parity=' + par);
  await A.page.evaluate(() => { delLitter(mine(DB.litters)[0].id); _runConfirm(null); });
  const par2 = await A.page.evaluate(() => mine(DB.sows)[0].parity);
  rec('Data accuracy', 'Deleting a mistaken farrowing record lowers parity again', par2 === 0, `parity stays ${par2} after the litter is deleted`);
});

test('Data accuracy', 'Dashboard "Buntis" counts only confirmed or likely pregnancies', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000021', pin: '1234' });
  await modal(A.page, () => openSowForm(), { '#swTag': 'S-01' }, () => saveSow(null));
  await A.page.evaluate(() => { openBreedForm(); document.getElementById('brSvc').value = todayStr(); saveBreeding(null); showTab('dash'); });
  const n = await A.page.evaluate(() => +document.querySelectorAll('#tab-dash .stat .n')[1].textContent);
  rec('Data accuracy', 'Dashboard "Buntis" counts only confirmed or likely pregnancies', n === 0,
    `sow served TODAY is already counted as pregnant (Buntis = ${n})`);
});

test('Data accuracy', 'Overdue pregnant sow shows a sensible day counter', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000022', pin: '1234' });
  await modal(A.page, () => openSowForm(), { '#swTag': 'S-01' }, () => saveSow(null));
  await A.page.evaluate(() => { openBreedForm(); document.getElementById('brSvc').value = addDays(todayStr(), -117); saveBreeding(null);
    var b = mine(DB.breedings)[0]; setPregResult(b.id, 'pregnant'); });
  const t = await A.page.evaluate(() => sowState(mine(DB.sows)[0]).t);
  rec('Data accuracy', 'Overdue pregnant sow shows a sensible day counter', !/D--/.test(t), `badge text "${t}"`);
});

test('Data accuracy', 'Batch economics: ADG, FCR, break-even, profit', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000023', pin: '1234' });
  const r = await A.page.evaluate(() => {
    var start = addDays(todayStr(), -100);
    var B = {id:'B1', farmerId:S.farmerId, active:true, name:'T', start:start, head:10, headStart:10, startKg:20, adg:650,
      curKg:85, curKgDate:todayStr(), feedKg:2000, pigletPrice:4000,
      exp:[{id:'x1', date:start, type:'feed', amt:60000, kg:2000}], sales:[]};
    DB.batches.push(B);
    var E1 = batchEcon(B, {mkt:0, feed:35, target:85});
    // then sell the whole batch: 10 head, 850 kg @ ₱200
    B.sales = [{id:'v1', date:todayStr(), head:10, kg:850, price:200}]; B.head = 0;
    var E2 = batchEcon(B, {mkt:0, feed:35, target:85});
    return {adg:E1.adg, fcr:E1.fcr, be2:E2.be, profit2:E2.profit, cost2:E2.projCost};
  });
  const ok = Math.round(r.adg) === 650 && Math.abs(r.fcr - 2000 / 650) < 1e-9 && Math.abs(r.cost2 - 100000) < 1e-6
    && Math.abs(r.be2 - 100000 / 850) < 1e-9 && Math.abs(r.profit2 - 70000) < 1e-6;
  rec('Data accuracy', 'Batch economics: ADG, FCR, break-even, profit', ok,
    `ADG ${r.adg.toFixed(1)} (650), FCR ${r.fcr.toFixed(3)} (3.077), cost ₱${r.cost2} (100000), BE ₱${r.be2.toFixed(2)} (117.65), profit ₱${r.profit2} (70000)`);
});

test('Data accuracy', 'Feed ration for light weanlings (7 kg)', async (E) => {
  const A = await E.open('A');
  const r = await A.page.evaluate(() => [rationFor(7), rationFor(12), rationFor(18), rationFor(60)]);
  rec('Data accuracy', 'Feed ration for light weanlings (7 kg)', r[0] < 0.6,
    `kg/head/day at 7/12/18/60 kg = ${r.join(' / ')} — a 7 kg weanling is given the 18 kg ration`);
});

test('Data accuracy', 'Herd PSY from weaned litters', async (E) => {
  const A = await E.open('A');
  const r = await A.page.evaluate(() => {
    var s = [{id:'s1'}], L = [{sowId:'s1', farrowDate:'2026-01-01', weanDate:'2026-01-29', alive:11, still:1, mummy:0, weanCount:10}];
    return herdStats(s, L, []);
  });
  const want = 10 * 365 / (114 + 28 + 7);
  rec('Data accuracy', 'Herd PSY from weaned litters', Math.abs(r.psy - want) < 1e-9, `PSY ${r.psy.toFixed(2)} (expected ${want.toFixed(2)}), pre-wean loss ${r.pwm.toFixed(1)}%`);
});

/* ======================== PERFORMANCE / UI ======================== */
test('Front end', 'Admin with 80 farms: tab switch stays under 300 ms', async (E) => {
  const A = await E.open('PERF', { viewport: { width: 1200, height: 900 } });
  const ms = await A.page.evaluate(() => {
    DB = blankDB(); DB.admin = {name:'Admin'};
    for (var f = 0; f < 80; f++) {
      var fid = 'f' + f; DB.farmers.push({id:fid, name:'F'+f, farm:'Farm '+f, mobile:'0917'+(1000000+f), active:true, created:'2026-01-01'});
      for (var s = 0; s < 8; s++) {
        var sid = fid + 's' + s; DB.sows.push({id:sid, farmerId:fid, tag:'S'+s, active:true, parity:2});
        DB.breedings.push({id:sid+'b', farmerId:fid, sowId:sid, serviceDate:addDays(todayStr(), -s*12), active:true, result:''});
        DB.litters.push({id:sid+'L', farmerId:fid, sowId:sid, farrowDate:addDays(todayStr(), -s*9), alive:10, active:true});
      }
      DB.batches.push({id:fid+'B', farmerId:fid, name:'B', start:addDays(todayStr(), -30), head:20, startKg:20, adg:650, active:true});
    }
    setSession({role:'admin'}); enterApp();
    var t0 = performance.now(); showTab('dash'); refresh(); return performance.now() - t0;
  });
  const n = await A.page.evaluate(() => DB.tasks.length);
  rec('Front end', 'Admin with 80 farms: tab switch stays under 300 ms', ms < 300, `${Math.round(ms)} ms per refresh with ${n} tasks (O(n²) task lookup + full localStorage write each render)`);
});

test('Front end', 'Typing in the Pagsusuri calculator survives a sync from another phone', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000030', pin: '1234' });
  await modal(A.page, () => openSowForm(), { '#swTag': 'S-01' }, () => saveSow(null)); await waitSync(A.page);
  const B = await E.open('B'); await login(B.page, '09170000030', '1234'); await waitSync(B.page);
  await A.page.evaluate(() => { showTab('analysis'); setAnView('calc'); });
  const ix = await A.page.evaluate(() => kwSheet('sow').r.findIndex((r) => r.m));
  await A.page.click('#kw-c-' + ix); await A.page.keyboard.type('187');
  await B.page.evaluate(() => { var s = mine(DB.sows)[0]; openSowForm(s.id); document.getElementById('swNotes').value = 'x'; saveSow(s.id); });
  await sleep(4000);
  const v = await A.page.$eval('#kw-c-' + ix, (e) => e.value);
  const focus = await A.page.evaluate(() => document.activeElement && document.activeElement.id);
  rec('Front end', 'Typing in the Pagsusuri calculator survives a sync from another phone', v === '187' && focus === 'kw-c-' + ix, `field shows "${v}", focus on ${focus} when the other phone saved`);
});

test('Front end', 'Installable / opens offline (manifest + service worker)', async (E) => {
  const A = await E.open('SW', { sw: true });
  await A.page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true), null, { timeout: 15000 });
  await A.page.reload(); await sleep(1500);
  const r = await A.page.evaluate(() => ({ manifest: !!document.querySelector('link[rel=manifest]'), sw: !!navigator.serviceWorker.controller }));
  await A.ctx.setOffline(true);
  let offlineOk = false;
  try { await A.page.reload({ timeout: 10000 }); offlineOk = await A.page.$eval('#loginView', (e) => !!e); } catch (e) {}
  await A.ctx.setOffline(false);
  rec('Front end', 'Installable / opens offline (manifest + service worker)', r.manifest && r.sw && offlineOk,
    `manifest: ${r.manifest}, service worker active: ${r.sw}, opens with no network: ${offlineOk}`);
});

test('Front end', 'Opens from the saved copy and offers a new version when one is deployed', async (E) => {
  const A = await E.open('A', { sw: true }); await signup(A.page, { mobile: '09170000034', pin: '1234' });
  await A.page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
  await A.page.reload(); await sleep(1500);
  const noBar = await A.page.evaluate(() => !document.getElementById('updBar'));
  E.srv.htmlSuffix = '\n<!-- new version -->';
  await A.page.reload(); await sleep(2500);
  const bar = await A.page.evaluate(() => { var b = document.getElementById('updBar'); return b ? b.textContent : ''; });
  const still = await A.page.evaluate(() => !!S);
  rec('Front end', 'Opens from the saved copy and offers a new version when one is deployed', noBar && /bagong bersyon/.test(bar) && still && !A.page.errors.length,
    `no notice before a deploy: ${noBar} · after: "${bar}" · still logged in: ${still}`);
});

test('Front end', 'No horizontal overflow on a 360 px phone (all tabs)', async (E) => {
  const A = await E.open('A', { viewport: { width: 360, height: 760 } }); await signup(A.page, { mobile: '09170000031', pin: '1234' });
  await farmWithSow(A.page);
  const bad = [];
  for (const t of ['dash', 'sows', 'litters', 'fatteners', 'health', 'analysis', 'guide', 'reports']) {
    await A.page.evaluate((t) => showTab(t), t);
    const w = await A.page.evaluate(() => document.documentElement.scrollWidth);
    if (w > 360) bad.push(`${t}:${w}px`);
  }
  rec('Front end', 'No horizontal overflow on a 360 px phone (all tabs)', !bad.length, bad.join(', '));
});

test('Front end', 'Phone tab bar: every tab opens with one tap, none hidden off-screen', async (E) => {
  const A = await E.open('A', { touch: true, viewport: { width: 360, height: 760 } }); await signup(A.page, { mobile: '09170000032', pin: '1234' });
  await farmWithSow(A.page);
  const res = [];
  const tap = async (sel) => { const b = await A.page.$eval(sel, (el, sel) => { const r = el.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y); return { x, y, on: r.right <= innerWidth + 1 && r.left >= -1 && r.width > 0, hit: !!(hit && hit.closest(sel)) }; }, sel);
    if (!b.on || !b.hit) return false; await A.page.touchscreen.tap(b.x, b.y); return true; };
  const opened = (t) => A.page.waitForFunction((t) => CUR_TAB === t && !document.getElementById('tab-' + t).classList.contains('hide'), t, { timeout: 2000 }).then(() => true, () => false);
  const main = await A.page.evaluate(() => phoneTabs());
  for (const t of main) res.push(t + ':' + ((await tap('#tabbtn-' + t)) && (await opened(t))));
  const extra = await A.page.evaluate(() => moreTabs().map((t) => t.id));
  for (const t of extra) {
    const okMore = await tap('#tabbtn-more');
    await sleep(150);
    const okBtn = okMore && await A.page.evaluate((t) => { var b = [...document.querySelectorAll('.more-btn')].find((x) => /tapTab\('(\w+)'\)/.exec(x.getAttribute('onclick'))[1] === t); if (!b) return false; b.click(); return true; }, t);
    res.push(t + ':' + (okBtn && (await opened(t))));
  }
  const lit = await A.page.$eval('#tabbtn-more', (b) => b.getAttribute('aria-current'));
  const scrollW = await A.page.$eval('#tabBar', (b) => b.scrollWidth <= b.clientWidth + 1);
  const ok = res.every((x) => x.endsWith('true')) && extra.length === 3 && lit === 'true' && scrollW && !A.page.errors.length;
  rec('Front end', 'Phone tab bar: every tab opens with one tap, none hidden off-screen', ok, `${res.join(' ')} · "Iba pa" lit: ${lit} · bar fits: ${scrollW}`);
});

test('Front end', 'No signal: records entered offline stay on the phone and reach phone B when signal returns', async (E) => {
  const A = await E.open('A', { sw: true }); await signup(A.page, { mobile: '09170000033', pin: '1234' });
  await A.page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
  await waitSync(A.page);
  await A.ctx.setOffline(true); E.cloud.faults.A = { offline: true };
  await A.page.reload({ timeout: 10000 }); await sleep(1500);                 // reopened with no signal
  const opened = await A.page.evaluate(() => !!S && !document.getElementById('appView').classList.contains('hide'));
  await modal(A.page, () => openSowForm(), { '#swTag': 'S-OFF' }, () => saveSow(null));
  await A.page.evaluate(() => { openLedgerForm('exp', { w: 'sow', cat: 'vet' }); document.getElementById('lxAmt').value = '1234'; saveLedger('exp'); });
  await sleep(1500);
  const pill = await A.page.$eval('#syncPill', (e) => e.textContent);
  const a = await A.page.evaluate(() => ({ sow: mine(DB.sows).length, exp: ledgerAll(S.farmerId).map((e) => e.cat + ':' + e.amt).join(','), err: document.getElementById('lxErr') ? document.getElementById('lxErr').textContent : '' }));
  await A.ctx.setOffline(false); E.cloud.faults.A = {};
  await A.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await sleep(6000);
  const B = await E.open('B'); await login(B.page, '09170000033', '1234'); await waitSync(B.page, 4000);
  const b = await B.page.evaluate(() => ({ sow: mine(DB.sows).some((s) => s.tag === 'S-OFF'), exp: ledgerAll(S.farmerId).some((e) => e.amt === 1234) }));
  const ok = opened && /offline/i.test(pill) && b.sow && b.exp;
  rec('Front end', 'No signal: records entered offline stay on the phone and reach phone B when signal returns', ok,
    `opened offline: ${opened} · badge "${pill}" · A ${JSON.stringify(a)} · phone B sees sow ${b.sow}, expense ${b.exp}`);
});

test('Kuwentahan', 'A new sales row is labelled as a sale, not an expense', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000062', pin: '1234' });
  const r = await A.page.evaluate(() => { showTab('analysis'); setAnView('calc'); kwKind('fat'); kwAdd('sale');
    var S0 = kwSheet('fat'), ix = S0.r.map((x) => x.g).lastIndexOf('sale'); kwAdd('oth'); var S1 = kwSheet('fat'), jx = S1.r.map((x) => x.g).lastIndexOf('oth');
    return { sale: document.getElementById('kw-t-' + ix).placeholder, cost: document.getElementById('kw-t-' + jx).placeholder }; });
  rec('Kuwentahan', 'A new sales row is labelled as a sale, not an expense', r.sale === 'Iba pang benta' && r.cost === 'Pangalan ng gastos', JSON.stringify(r));
});

/* ======================== PAGSUSURI + KALUSUGAN ======================== */
test('Pagsusuri', 'Expense entered on phone A shows on phone B; a delete on B reaches A', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000041', pin: '1234' });
  await waitSync(A.page);
  const B = await E.open('B'); await login(B.page, '09170000041', '1234'); await waitSync(B.page);
  await modal(A.page, () => { showTab('analysis'); openLedgerForm('exp', { w: 'month', cat: 'elec' }); }, { '#lxM_elec': '1850' }, () => saveLedger('exp'));
  // both phones add at the same moment
  await Promise.all([
    modal(A.page, () => openLedgerForm('exp', { w: 'month', cat: 'water' }), { '#lxM_water': '400' }, () => saveLedger('exp')),
    modal(B.page, () => openLedgerForm('exp', { w: 'month', cat: 'labor' }), { '#lxM_labor': '3000' }, () => saveLedger('exp')),
  ]);
  await waitSync(A.page, 4000); await waitSync(B.page, 1500);
  const sumOf = (pg) => pg.evaluate(() => ledgerAll(S.farmerId).reduce((t, e) => t + e.amt, 0));
  const a1 = await sumOf(A.page), b1 = await sumOf(B.page);
  await B.page.evaluate(() => { var e = ledgerAll(S.farmerId).filter((x) => x.cat === 'elec')[0]; ledgerDel(S.farmerId, e.id); saveDB(); });
  await waitSync(B.page, 3500); await waitSync(A.page, 1000);
  const a2 = await sumOf(A.page);
  rec('Pagsusuri', 'Expense entered on phone A shows on phone B; a delete on B reaches A',
    a1 === 5250 && b1 === 5250 && a2 === 3400, `A ₱${a1}, B ₱${b1} (want 5250); after delete on B, A ₱${a2} (want 3400)`);
});

test('Pagsusuri', 'Cost per piglet and SRP match the HOG PRODUCTION workbook', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000042', pin: '1234' });
  const r = await A.page.evaluate(() => {
    var fid = S.farmerId, t = todayStr(), d0 = addDays(t, -150);
    DB.sows.push({id:'s1', farmerId:fid, tag:'S-01', parity:1, active:true});
    DB.litters.push({id:'L1', farmerId:fid, sowId:'s1', farrowDate:addDays(t, -60), alive:11, still:0, mummy:0,
      weanDate:addDays(t, -30), weanCount:10, active:true});
    function put(e){ e.id = uid('lx'); e.date = e.date || d0; ledgerPut(fid, cleanLedger(e, e.id, fid)); }
    /* the workbook's FS for SOW, one cycle */
    put({k:'exp', cat:'feed', unit:'sow', feed:'grower', bags:0.5, kgBag:50, kg:25, amt:0.5*2113});
    put({k:'exp', cat:'feed', unit:'sow', feed:'gestating', bags:4, kgBag:50, kg:200, amt:4*1977});
    put({k:'exp', cat:'feed', unit:'sow', feed:'lactating', bags:3.96, kgBag:50, kg:198, amt:3.96*2113});
    put({k:'exp', cat:'feed', unit:'sow', feed:'booster', amt:500});
    put({k:'exp', cat:'feed', unit:'sow', feed:'prestarter', bags:3.75, kgBag:20, kg:75, amt:3.75*1544});
    put({k:'exp', cat:'elec', unit:'sow', amt:2000});
    /* sow 30,000 → 10,000 cull value over 3 years; pen 25,000 over 3 years — half a year each */
    var half = Math.round(365/2);
    put({k:'asset', cat:'breeder', unit:'sow', value:30000, salvage:10000, years:3, amt:30000, date:addDays(t, -(half-1))});
    put({k:'asset', cat:'building', unit:'sow', value:25000, salvage:0, years:3, amt:25000, date:addDays(t, -(half-1))});
    saveDB();
    var P = econPrefs(); P.roi = 15;
    var R = farmFS(fid, addDays(t, -(half-1)), t, P);
    var Hs = herdStats(mine(DB.sows), mine(DB.litters), mine(DB.breedings));
    var M = sowMetrics(R, Hs, fid, P);
    showTab('analysis');
    return {total:R.sow.tc, per:M.perPiglet, srp:M.srp, feed:R.sow.cost.feed, html:document.getElementById('tab-analysis').innerText.length};
  });
  // workbook: total 33,121.98 · per piglet 3,312.20 · SRP 3,809.03
  const ok = Math.abs(r.total - 33121.98) < 40 && Math.abs(r.per - 3312.20) < 4 && Math.abs(r.srp - 3809.03) < 5;
  rec('Pagsusuri', 'Cost per piglet and SRP match the HOG PRODUCTION workbook', ok && !A.page.errors.length,
    `total ₱${r.total.toFixed(2)} (33,121.98), per piglet ₱${r.per.toFixed(2)} (3,312.20), SRP ₱${r.srp.toFixed(2)} (3,809.03)` + (A.page.errors.length ? ' · page errors' : ''));
});

test('Pagsusuri', 'Ledger feed for a batch drives FCR and break-even automatically', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000043', pin: '1234' });
  const r = await A.page.evaluate(() => {
    var fid = S.farmerId, t = todayStr(), start = addDays(t, -100);
    DB.batches.push({id:'B1', farmerId:fid, active:true, name:'T', start:start, head:10, headStart:10, startKg:20, adg:650,
      pigletPrice:4000, curKg:85, curKgDate:t});
    saveDB();
    var before = batchEcon(getBatch('B1'));
    /* 20 bags × 50 kg bought for the batch through the farm ledger, + a power bill for the whole farm */
    ledgerPut(fid, cleanLedger({k:'exp', cat:'feed', unit:'fat', bid:'B1', bags:36, kgBag:50, kg:1800, amt:36*2100, date:addDays(start, 5)}, 'lxA', fid));
    ledgerPut(fid, cleanLedger({k:'exp', cat:'elec', unit:'all', amt:3000, date:addDays(t, -20)}, 'lxB', fid));
    saveDB();
    var E2 = batchEcon(getBatch('B1'));
    return {fcr0:before.fcr, fcr:E2.fcr, adg:E2.adg, share:E2.cost.share, feed:E2.cost.feed};
  });
  // 1,800 kg feed ÷ (85−20)×10 = 650 kg gain → FCR 2.77; ADG (85−20)/100 days = 650 g
  const ok = r.fcr0 === null && Math.abs(r.fcr - 1800 / 650) < 0.01 && Math.abs(r.adg - 650) < 1 && Math.abs(r.share - 3000) < 1 && r.feed === 75600;
  rec('Pagsusuri', 'Ledger feed for a batch drives FCR and break-even automatically', ok,
    `FCR ${r.fcr0} → ${r.fcr && r.fcr.toFixed(2)} (2.77), ADG ${Math.round(r.adg)} (650), shared power ₱${Math.round(r.share)} (3000, no sows so all to fattening), feed ₱${r.feed}`);
});

test('Pagsusuri', 'Backup restore keeps the ledger and drops unsafe entries', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000044', pin: '1234' });
  const r = await A.page.evaluate(() => {
    var fid = S.farmerId, good = {k:'exp', cat:'elec', unit:'all', amt:999, date:todayStr()};
    var file = JSON.parse(JSON.stringify(DB));
    file.ledger = {}; file.ledger[fid] = {okId:good, 'bad"><img src=x onerror=alert(1)>':good};
    file.ledger['x"y'] = {z:good};
    var out = null;
    var dt = new DataTransfer(); dt.items.add(new File([JSON.stringify(file)], 'b.json'));
    openModal('r', '<input type="file" id="restoreFile"><div id="rsErr"></div>');
    document.getElementById('restoreFile').files = dt.files;
    window.confirmBox = function(t, m, ok, cb){ cb(); };
    doRestore(false);
    return new Promise((res) => setTimeout(() => res({ids:Object.keys(DB.ledger[S.farmerId] || {}), farms:Object.keys(DB.ledger), pend:!!(DB.syncPending[fid]||{})['l:okId']}), 600));
  });
  rec('Pagsusuri', 'Backup restore keeps the ledger and drops unsafe entries',
    r.ids.join() === 'okId' && r.farms.length === 1 && r.pend, `kept ${r.ids.join()} · farms ${r.farms.length} · queued for cloud: ${r.pend}`);
});

test('Kalusugan', 'Symptom check ranks diseases for the right age group', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000045', pin: '1234' });
  const r = await A.page.evaluate(() => {
    var o = (a) => { var m = {}; a.forEach((k) => m[k] = true); return m; };
    var biik = sxAnalyze(o(['pagtatae', 'tae_lahat', 'pagsusuka', 'ayaw_kumain']), 'biik').list.slice(0, 3).map((x) => x.d.id);
    var palaki = sxAnalyze(o(['ubo', 'mahirap_huminga', 'lagnat']), 'palaki').list.slice(0, 3).map((x) => x.d.id);
    var urg = sxUrgency(o(['lagnat', 'pula_balat', 'biglaang_pagkamatay']));
    return {biik, palaki, urg: urg.lvl};
  });
  const ok = r.biik.indexOf('ped') >= 0 && r.urg === 'report' && r.palaki.some((x) => ['pneumonia', 'app', 'flu', 'prrs'].indexOf(x) >= 0);
  rec('Kalusugan', 'Symptom check ranks diseases for the right age group', ok,
    `piglets with watery scours: ${r.biik.join(', ')} · growers with cough: ${r.palaki.join(', ')} · ASF-like signs: ${JSON.stringify(r.urg).slice(0, 40)}`);
});

test('Pagsusuri', 'One expense form: fattening (feed, piglets, biologics, death), monthly, building', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000047', pin: '1234' });
  await modal(A.page, () => openBatchForm(), { '#baName': 'Batch 1', '#baHead': 10, '#baKg': 20 }, () => saveBatch(null));
  const r = await A.page.evaluate(() => {
    var B = mine(DB.batches)[0], fid = S.farmerId;
    function exp(w, cat, f){ openLedgerForm('exp', { w: w, cat: cat, bid: B.id }); for (var k in f) document.getElementById(k).value = f[k]; saveLedger('exp'); }
    var ym = todayStr().slice(0, 7);
    exp('fat', 'feed', { lxBags: 30, lxTotal: 54000 });
    var feedE = ledgerAll(fid).filter((e) => e.cat === 'feed')[0];
    exp('fat', 'piglet', { lxHead: 10, lxEach: 4000 });
    exp('fat', 'vet', { lxAmt: 800 });
    exp('fat', 'dead', { lxHead: 1, lxAmt: 150 });
    exp('month', 'elec', { lxMonth: ym, lxM_elec: 1900 });
    exp('month', 'labor', { lxMonth: ym, lxM_labor: 3000 });
    openLedgerForm('asset'); document.getElementById('lxCat').value = 'building'; document.getElementById('lxValue').value = '30000'; saveLedger('asset');
    var all = ledgerAll(fid), E1 = batchEcon(getBatch(B.id));
    var month = all.filter((e) => e.mo);
    var headAfter = getBatch(B.id).head;
    var dead = all.filter((e) => e.cat === 'dead')[0];
    window.confirmBox = function (t, m, ok, cb) { cb(); };
    delLedger(fid, dead.id);
    return { n: all.length, head: headAfter, headBack: getBatch(B.id).head, piglet: E1.cost.piglet, feedKg: E1.feedUsed,
      lost: E1.lost, deadLoss: Math.round(E1.deadLoss), monthAll: month.every((e) => e.unit === 'all' && e.date.slice(0, 7) === ym),
      bldg: all.filter((e) => e.k === 'asset')[0].unit, feed: [feedE.amt, feedE.kg] };
  });
  const ok = r.n === 7 && r.head === 9 && r.headBack === 10 && r.piglet === 40000 && r.lost === 1 && r.deadLoss > 4000 && r.monthAll && r.bldg === 'all' && r.feed[0] === 54000 && r.feed[1] === 1500;
  rec('Pagsusuri', 'One expense form: fattening (feed, piglets, biologics, death), monthly, building', ok,
    `${r.n} entries · head ${r.head} after 1 death, ${r.headBack} after deleting it · piglets ₱${r.piglet} · lost investment ₱${r.deadLoss} · monthly → whole farm: ${r.monthAll} · building → ${r.bldg} · feed total ₱${r.feed[0]} for ${r.feed[1]} kg`);
});

test('Pagsusuri', 'Monthly costs: each item keeps its own amount (no repeated figure)', async (E) => {
  const A = await E.open('A', { viewport: { width: 1280, height: 900 } }); await signup(A.page, { mobile: '09170000049', pin: '1234' });
  await A.page.evaluate(() => { showTab('analysis'); openLedgerForm('exp', { w: 'month' }); });
  await A.page.fill('#lxM_labor', '3000');
  await A.page.fill('#lxM_elec', '1850');
  await A.page.fill('#lxM_water', '420');
  await A.page.click('.modal button.btn:not(.ghost)');
  await sleep(300);
  // fattening: a typed amount must not follow to another kind of cost
  await A.page.evaluate(() => openLedgerForm('exp', { w: 'sow', cat: 'vet' }));
  await A.page.fill('#lxAmt', '777');
  await A.page.evaluate(() => lxSetCat('other'));
  const carried = await A.page.inputValue('#lxAmt');
  await A.page.evaluate(() => closeModal());
  // the same month again shows what is already recorded
  await A.page.evaluate(() => openLedgerForm('exp', { w: 'month' }));
  const shown = await A.page.evaluate(() => (document.querySelector('#lxM_elec').parentElement.querySelector('.lx-done') || {}).textContent || '');
  const saved = await A.page.evaluate(() => ledgerAll(S.farmerId).map((e) => e.cat + ':' + e.amt).sort().join(' '));
  const ok = saved === 'elec:1850 labor:3000 water:420' && carried === '' && /1,850/.test(shown) && A.page.errors.length === 0;
  rec('Pagsusuri', 'Monthly costs: each item keeps its own amount (no repeated figure)', ok,
    `saved [${saved}] · amount after switching type: "${carried}" (want empty) · reopen shows "${shown}"`);
});

test('Pagsusuri', 'Money records page: simple words, sales by source, farm performance', async (E) => {
  const A = await E.open('A', { viewport: { width: 1280, height: 900 } }); await signup(A.page, { mobile: '09170000050', pin: '1234' });
  await modal(A.page, () => openBatchForm(), { '#baName': 'Batch 1', '#baHead': 10, '#baKg': 20, '#baPig': 4000 }, () => saveBatch(null));
  const r = await A.page.evaluate(() => {
    var B = mine(DB.batches)[0];
    openLedgerForm('exp', { w: 'fat', cat: 'feed', bid: B.id }); document.getElementById('lxBags').value = 30; document.getElementById('lxTotal').value = 54000; saveLedger('exp');
    setEconPref('mkt', 190); showTab('analysis'); setAnView('money');
    var t = document.getElementById('tab-analysis').innerText;
    showTab('fatteners'); var bc = document.getElementById('tab-fatteners').innerText;
    var E1 = batchEcon(getBatch(B.id));
    return { stock: Math.round(E1.feedStock), left: Math.round(E1.feedLeft), need: Math.round(E1.feedLeft + E1.feedStock),
      bad: (t + ' ' + bc).match(/\b(ADG|FCR|PSY|ROI|SRP|[Bb]reak-even|[Dd]epreciation)\b/g) || [],
      opts: document.querySelectorAll('#tab-analysis .an-opt').length === 0 ? (showTab('analysis'), document.querySelectorAll('#tab-analysis .an-opt').length) : 2,
      src: /Saan galing ang benta/.test(t), perf: /Takbo ng babuyan/.test(t), price: /walang lugi/.test(t), btn: /\+ Gastos/.test(t) && /\+ Benta/.test(t), cost: /54,000/.test(t) };
  });
  // 30 bags (1,500 kg) logged as the cycle total on day 0: only the rest of the need is still to buy
  const ok = r.bad.length === 0 && r.src && r.perf && r.price && r.btn && r.cost && r.opts === 2 && A.page.errors.length === 0 && r.stock === 1500 && r.left === r.need - 1500;
  rec('Pagsusuri', 'Money records page: simple words, sales by source, farm performance', ok,
    `feed still to buy ${r.left} kg of ${r.need} kg (1,500 kg bought) · words ${JSON.stringify(r.bad)} · 2 options ${r.opts} · sources ${r.src} · performance ${r.perf} · walang lugi ${r.price} · buttons ${r.btn} · cost shown ${r.cost} · errors ${A.page.errors.length}`);
});

/* ======================== HERD FLOW: sold / cull / move ======================== */
test('Herd flow', 'Inahin sold as cull: actual value goes to the money records and the calculator; undo brings her back', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000070', pin: '1234' });
  await farmWithSow(A.page, 20);
  const r = await A.page.evaluate(() => {
    var s = mine(DB.sows)[0]; showTab('sows');
    var btn = /Ibenta \/ Tanggalin/.test(document.getElementById('tab-sows').innerText);
    openCullForm(s.id);
    document.getElementById('coKg').value = 180; document.getElementById('coPrice').value = 80; coCalc();
    var amt = document.getElementById('coAmt').value;
    saveCull(s.id);
    var e = ledgerAll(S.farmerId).filter((x) => x.ref === s.id)[0];
    var listed = /Naibenta o tinanggal na inahin/.test(document.getElementById('tab-sows').innerText);
    var tasksLeft = DB.tasks.filter((t) => t.refId === s.id && !t.done && t.due > todayStr()).length;
    var br = DB.breedings.filter((b) => b.sowId === s.id && b.active !== false).length;
    showTab('analysis'); setAnView('money');
    var t = document.getElementById('tab-analysis').innerText;
    var R = farmFS(S.farmerId, addDays(todayStr(), -30), todayStr(), econPrefs());
    setAnView('calc');
    var ix = kwSheet('sow').r.findIndex((x) => x.k === 'dep' && x.g === 'dir');
    var hint = /Aktwal na benta ng tinanggal mong inahin/.test(document.getElementById('tab-analysis').innerText);
    kwUseSalv(ix, salvageStats(S.farmerId).avg);
    var used = kwSheet('sow').r[ix].s;
    var out = { btn, amt, inc: e && e.k === 'inc' && e.cat === 'cull' && e.amt === 14400 && e.head === 1, active: s.active, listed, tasksLeft, br,
      cull: R.sow.rev.cull, cullHead: R.cullHead, shown: /14,400/.test(t), hint, used };
    undoCull(s.id); _runConfirm(null);
    out.back = s.active === true && !s.out && !ledgerAll(S.farmerId).some((x) => x && x.ref === s.id);
    out.brBack = DB.breedings.filter((b) => b.sowId === s.id && b.active !== false).length;
    return out;
  });
  const ok = r.btn && r.amt === '14400' && r.inc && r.active === false && r.listed && r.tasksLeft === 0 && r.br === 0 && r.cull === 14400 && r.cullHead === 1 &&
    r.shown && r.hint && r.used === 14400 && r.back && r.brBack === 1 && !A.page.errors.length;
  rec('Herd flow', 'Inahin sold as cull: actual value goes to the money records and the calculator; undo brings her back', ok, JSON.stringify(r));
});

test('Herd flow', 'Biik: sell part of a litter, move the rest to Palakihin; phone B sees both', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000071', pin: '1234' });
  await modal(A.page, () => openSowForm(), { '#swTag': 'S-01' }, () => saveSow(null));
  await A.page.evaluate(() => {
    var s = mine(DB.sows)[0];
    DB.litters.push({ id: uid('L'), farmerId: S.farmerId, sowId: s.id, farrowDate: addDays(todayStr(), -30), alive: 11, active: true,
      weanDate: addDays(todayStr(), -2), weanCount: 10, weanKg: 7.5 });
    saveDB(); refresh();
  });
  await waitSync(A.page);
  const B = await E.open('B'); await login(B.page, '09170000071', '1234'); await waitSync(B.page);
  const r = await A.page.evaluate(() => {
    var L = mine(DB.litters)[0]; showTab('litters');
    var t0 = document.getElementById('tab-litters').innerText;
    openPigSell(L.id); document.getElementById('psHead').value = 4; document.getElementById('psEach').value = 3500; psCalc(); savePigSell(L.id);
    openToFat(L.id); var defHead = document.getElementById('tfHead').value, defVal = document.getElementById('tfVal').value; saveToFat(L.id);
    var Bt = mine(DB.batches)[0];
    var t1 = document.getElementById('tab-litters').innerText;
    var pigTasks = DB.tasks.filter((t) => t.refId === L.id && !t.done && t.due > todayStr()).length;
    var R = farmFS(S.farmerId, addDays(todayStr(), -30), todayStr(), econPrefs());
    return { btns: /Ibenta \(SOLD\)/.test(t0) && /Ilipat sa Palakihin/.test(t0), left: litterLeft(L), defHead, defVal,
      batch: Bt && { head: Bt.head, src: Bt.src, kg: Bt.startKg, price: Bt.pigletPrice, litter: Bt.litterId === L.id },
      done: /Naibenta \/ nailipat lahat/i.test(t1), pigTasks, pigRev: R.sow.rev.piglet, pigSold: R.pigSold };
  });
  await waitSync(A.page, 3500);
  const b = await B.page.evaluate(() => { var L = mine(DB.litters)[0]; var Bt = mine(DB.batches)[0];
    return { outs: (L.out || []).length, left: litterLeft(L), head: Bt ? Bt.head : null, inc: ledgerAll(S.farmerId).filter((e) => e.cat === 'piglet').length }; });
  const ok = r.btns && r.left === 0 && r.defHead === '6' && r.defVal === '3500' && r.batch && r.batch.head === 6 && r.batch.src === 'own' && r.batch.kg === 7.5 &&
    r.batch.price === 3500 && r.batch.litter && r.done && r.pigTasks === 0 && r.pigRev === 14000 && r.pigSold === 4 &&
    b.outs === 2 && b.left === 0 && b.head === 6 && b.inc === 1 && !A.page.errors.length && !B.page.errors.length;
  rec('Herd flow', 'Biik: sell part of a litter, move the rest to Palakihin; phone B sees both', ok, `A ${JSON.stringify(r)} · B ${JSON.stringify(b)}`);
});

test('Herd flow', 'Palakihin: keep 2 as breeders, sell the rest; nobody counted dead; phone B sees the new gilts', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000072', pin: '1234' });
  await modal(A.page, () => openBatchForm(), { '#baName': 'Batch 1', '#baHead': 10, '#baKg': 20 }, () => saveBatch(null));
  await waitSync(A.page);
  const B = await E.open('B'); await login(B.page, '09170000072', '1234'); await waitSync(B.page);
  const r = await A.page.evaluate(() => {
    var Bt = mine(DB.batches)[0]; showTab('fatteners');
    var t0 = document.getElementById('tab-fatteners').innerText;
    openToBreed(Bt.id); document.getElementById('tbHead').value = 2; tbTags();
    var tags = document.getElementById('tbTags').value;
    document.getElementById('tbKg').value = 90; document.getElementById('tbVal').value = 15000; saveToBreed(Bt.id);
    var gilts = mine(DB.sows).map((s) => s.tag + ':' + s.parity + ':' + (s.fromBatch === Bt.id));
    openSaleForm(Bt.id); document.getElementById('slKg').value = 760; document.getElementById('slPrice').value = 190; addSale(Bt.id, 1);
    var modalOpen = !!document.getElementById('slKg');
    var EC = batchEcon(Bt);
    var tasks = DB.tasks.filter((t) => t.refId === Bt.id && !t.done).length;
    return { btns: /Ibenta \(SOLD\)/.test(t0) && /Gawing inahin/.test(t0), tags, gilts, head: Bt.head, lost: EC.lost, finished: EC.finished,
      sold: EC.soldHead, rev: EC.revenueSold, modalOpen, tasks, mkt: econPrefs().mkt };
  });
  await waitSync(A.page, 3500);
  const b = await B.page.evaluate(() => { var Bt = mine(DB.batches)[0]; return { sows: mine(DB.sows).map((s) => s.tag).sort().join(','), head: Bt.head, lost: batchEcon(Bt).lost }; });
  const ok = r.btns && r.tags === 'G-01, G-02' && r.gilts.join() === 'G-01:0:true,G-02:0:true' && r.head === 0 && r.lost === 0 && r.finished &&
    r.sold === 10 && r.rev === 760 * 190 + 30000 && !r.modalOpen && r.tasks === 0 && r.mkt === 190 &&
    b.sows === 'G-01,G-02' && b.head === 0 && b.lost === 0 && !A.page.errors.length;
  rec('Herd flow', 'Palakihin: keep 2 as breeders, sell the rest; nobody counted dead; phone B sees the new gilts', ok, `A ${JSON.stringify(r)} · B ${JSON.stringify(b)}`);
});

test('Herd flow', '"+ Benta" in Pagsusuri reaches piglets, fatteners and sows', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000073', pin: '1234' });
  await modal(A.page, () => openSowForm(), { '#swTag': 'S-01' }, () => saveSow(null));
  await modal(A.page, () => openBatchForm(), { '#baName': 'Batch 1', '#baHead': 5, '#baKg': 20 }, () => saveBatch(null));
  const r = await A.page.evaluate(() => {
    var s = mine(DB.sows)[0];
    DB.litters.push({ id: uid('L'), farmerId: S.farmerId, sowId: s.id, farrowDate: addDays(todayStr(), -30), alive: 9, active: true, weanDate: todayStr(), weanCount: 9, weanKg: 7 });
    saveDB(); showTab('analysis'); setAnView('money'); openSaleChooser();
    var t = document.getElementById('modalBody') ? document.getElementById('modalBody').innerText : document.body.innerText;
    var ok = /Anak ni S-01/.test(t) && /Batch 1/.test(t) && /S-01/.test(t) && /Iba pang benta/.test(t);
    closeModal();
    return { ok };
  });
  rec('Herd flow', '"+ Benta" in Pagsusuri reaches piglets, fatteners and sows', r.ok && !A.page.errors.length, JSON.stringify(r));
});

test('Iskedyul', 'Owner sets weaning to day 30 and adds own activities; reminders follow on both phones', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000048', pin: '1234' });
  await farmWithSow(A.page, 20);
  await modal(A.page, () => openBatchForm(), { '#baName': 'Batch 1', '#baHead': 10, '#baKg': 20 }, () => saveBatch(null));
  await A.page.evaluate(() => {
    var fid = S.farmerId, s0 = mine(DB.sows)[0];
    DB.litters.push({ id: 'L1', farmerId: fid, sowId: s0.id, farrowDate: addDays(todayStr(), -5), alive: 10, active: true }); saveDB();
    openSchedule('pig');
    document.getElementById('sc_off_pig_5').value = '30';      // wean
    document.getElementById('sc_off_pig_1').value = '3';       // iron
    document.getElementById('sc_on_pig_4').checked = false;    // no day-14 check
    schSetGrp('fat'); schAdd();
    var id = Object.keys(SCH.items).filter((k) => SCH.items[k].custom)[0];
    document.getElementById('sc_t_' + id).value = 'Bitamina sa tubig';
    document.getElementById('sc_off_' + id).value = '10';
    document.getElementById('sc_rep_' + id).value = '14';
    document.getElementById('sc_n_' + id).value = '3';
    schSetGrp('farm'); schAdd();
    var id2 = Object.keys(SCH.items).filter((k) => SCH.items[k].custom && SCH.items[k].grp === 'farm')[0];
    document.getElementById('sc_t_' + id2).value = 'Disinfect ng kulungan';
    document.getElementById('sc_rep_' + id2).value = '7';
    saveSchedule();
  });
  await waitSync(A.page, 3000);
  const look = (p) => p.evaluate(() => {
    var T = myTasks(), f = (re) => T.filter((t) => re.test(t.title));
    var L = DB.litters.filter((l) => l.id === 'L1')[0];
    var wean = f(/Pagwawalay/)[0], iron = f(/Iron/)[0], nurs = f(/nursery/)[0];
    return { wean: wean && daysBetween(L.farrowDate, wean.due), iron: iron && daysBetween(L.farrowDate, iron.due),
      nursery: nurs && daysBetween(L.farrowDate, nurs.due), check: f(/Timbangin at suriin/).length,
      vit: f(/Bitamina sa tubig/).map((t) => daysBetween(mine(DB.batches)[0].start, t.due)).sort((a, b) => a - b).join(','),
      farm: f(/Disinfect ng kulungan/).length };
  });
  const a = await look(A.page);
  const B = await E.open('B'); await login(B.page, '09170000048', '1234'); await waitSync(B.page, 3500);
  const b = await look(B.page);
  const ok = a.wean === 30 && a.iron === 3 && a.nursery === 33 && a.check === 0 && a.vit === '10,24,38' && a.farm >= 1 && JSON.stringify(a) === JSON.stringify(b);
  rec('Iskedyul', 'Owner sets weaning to day 30 and adds own activities; reminders follow on both phones', ok,
    `A ${JSON.stringify(a)} · B ${JSON.stringify(b)} (want wean 30, iron 3, nursery 33, no day-14 check, vitamins 10,24,38)`);
});

/* ======================== KUWENTAHAN NG KITA (calculator) ======================== */
test('Kuwentahan', 'Calculator starts on the workbook figures (piglets and fatteners)', async (E) => {
  const A = await E.open('A', { viewport: { width: 1280, height: 900 } }); await signup(A.page, { mobile: '09170000060', pin: '1234' });
  const r = await A.page.evaluate(() => {
    showTab('analysis');
    var C = kwCalc(kwSheet('sow')), D = kwCalc(kwSheet('fat'));
    kwKind('fat'); var t2 = document.getElementById('tab-analysis').innerText; kwKind('sow');
    var t = document.getElementById('tab-analysis').innerText + ' ' + t2;
    return { cost: C.cost, per: C.perHead, srp: C.target, mo: C.month, fcost: D.cost, perKg: D.perKg, fmo: D.month,
      bad: t.match(/\b(ADG|FCR|PSY|ROI|SRP|[Bb]reak-even|[Dd]epreciation)\b/g) || [], saved: Object.keys((DB.calc || {})[S.farmerId] || {}).length };
  });
  // FS for SOW: 33,121.98 · 3,312.20 · 3,809.03 · 828.05/month. FS_Fattening (5 heads): ₱159.86/kg, 62.54/cycle ÷ 4 months
  const ok = Math.abs(r.cost - 33121.98) < 0.01 && Math.abs(r.per - 3312.20) < 0.01 && Math.abs(r.srp - 3809.03) < 0.01 &&
    Math.abs(r.mo - 828.05) < 0.01 && Math.abs(r.perKg - 159.86) < 0.01 && Math.abs(r.fmo - 15.64) < 0.01 &&
    r.bad.length === 0 && r.saved === 0 && !A.page.errors.length;
  rec('Kuwentahan', 'Calculator starts on the workbook figures (piglets and fatteners)', ok,
    `sow ₱${r.cost.toFixed(2)} / ₱${r.per.toFixed(2)} per piglet / ₱${r.srp.toFixed(2)} / ₱${r.mo.toFixed(2)} a month · fat ₱${r.perKg.toFixed(2)}/kg, ₱${r.fmo.toFixed(2)} a month · words ${JSON.stringify(r.bad)} · saved before any edit: ${r.saved}`);
});

test('Kuwentahan', 'Typing updates the net income live and the sheet reaches phone B', async (E) => {
  const A = await E.open('A'); await signup(A.page, { mobile: '09170000061', pin: '1234' }); await waitSync(A.page);
  const B = await E.open('B'); await login(B.page, '09170000061', '1234'); await waitSync(B.page);
  await A.page.evaluate(() => showTab('analysis'));
  const ix = await A.page.evaluate(() => kwSheet('sow').r.findIndex((r) => r.m));
  await A.page.fill('#kw-c-' + ix, '4000');                 // actual price per piglet
  const live = await A.page.$eval('[data-o="net"]', (e) => e.textContent);
  // a bag count typed straight in replaces the Days × kilo/day helper
  const gi = await A.page.evaluate(() => kwSheet('sow').r.findIndex((r) => /Gestating/.test(r.t)));
  await A.page.fill('#kw-q-' + gi, '5'); await A.page.press('#kw-q-' + gi, 'Tab');
  await waitSync(A.page, 3500);
  const b = await B.page.evaluate(() => { showTab('analysis'); var S0 = kwSheet('sow'), C = kwCalc(S0);
    var g = S0.r.filter((r) => /Gestating/.test(r.t))[0];
    return { price: C.price, bags: g.q, days: g.d, net: Math.round(C.net * 100) / 100, n: kwSheets('sow').length }; });
  // sales 10 × 4,000 = 40,000; cost 33,121.98 + 1 extra bag of gestating (1,977) = 35,098.98
  const ok = /6,878\.02/.test(live) && Math.abs(b.net - 4901.02) < 0.01 && b.price === 4000 && b.bags === 5 && b.days === '' && b.n === 1;
  rec('Kuwentahan', 'Typing updates the net income live and the sheet reaches phone B', ok,
    `A showed ${live} after the price; B sees ${JSON.stringify(b)} (want net 4,901.02, price 4000, 5 bags, 1 sheet)`);
});

(async () => {
  for (const t of T) {
    if (only && !t.name.toLowerCase().includes(only.toLowerCase()) && !t.area.toLowerCase().includes(only.toLowerCase())) continue;
    const E = await setup();
    try { await t.fn(E); } catch (e) { rec(t.area, t.name, false, 'ERROR ' + (e.message || e).split('\n')[0]); }
    finally { await E.close(); }
  }
  
  const f = R.filter((r) => r.pass === false).length, p = R.filter((r) => r.pass === true).length;
  console.log(`\n${p} passed, ${f} failed`);
})();
