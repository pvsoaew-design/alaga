import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, getDocs, collection, collectionGroup, query, where, writeBatch } from 'firebase/firestore';
import fs from 'fs';

const env = await initializeTestEnvironment({ projectId: 'alaga-rules-test',
  firestore: { rules: fs.readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8085 } });
const out = []; let fail = 0;
async function t(name, p) { try { await p; out.push('PASS ' + name); } catch (e) { fail++; out.push('FAIL ' + name + ' — ' + (e.message || e).split('\n')[0]); } }
const db = (uid) => uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore();
const M = { merge: true };
const anon = db(null), u1 = db('u1'), u2 = db('u2'), u3 = db('u3'), adm = db('a1');

await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'admins', 'a1'), { name: 'Admin' }); });

// --- farmer u1 signs up: profile + pointer + records + state in one batch (as cloudPush does)
const calc = { kw_1: { id: 'kw_1', kind: 'sow', name: 'Cycle 1', r: [{ g: 'sale', k: 'q', m: 1, q: 10, c: '' }] } };
let b = writeBatch(u1);
b.set(doc(u1, 'farms', 'F1'), { id: 'F1', name: 'Juan', mobile: '09170000001', uid: 'u1', active: true, updated: 'x' }, M);
b.set(doc(u1, 'logins', '09170000001'), { farmId: 'F1', uid: 'u1', mobile: '09170000001' }, M);
b.set(doc(u1, 'farms', 'F1', 'sows', 's1'), { id: 's1', farmerId: 'F1', tag: 'S-01' }, M);
b.set(doc(u1, 'farms', 'F1', 'state', 'main'), { farmerId: 'F1', updated: 'x', taskDone: { a: 'd' }, ledger: { l1: { amt: 5 } }, calc }, M);
await t('farmer first upload (profile + pointer + records + calculator) in one batch', assertSucceeds(b.commit()));

await t('farmer reads own farm, records and state', assertSucceeds(Promise.all([
  getDoc(doc(u1, 'farms', 'F1')), getDocs(collection(u1, 'farms', 'F1', 'sows')), getDoc(doc(u1, 'farms', 'F1', 'state', 'main'))])));
await t('farmer finds farm by uid (query)', assertSucceeds(getDocs(query(collection(u1, 'farms'), where('uid', '==', 'u1')))));
await t('farmer saves a calculator sheet later', assertSucceeds(setDoc(doc(u1, 'farms', 'F1', 'state', 'main'), { farmerId: 'F1', updated: 'y', calc: { kw_2: { id: 'kw_2', kind: 'fat', r: [] } } }, M)));
await t('farmer deletes a calculator sheet (null)', assertSucceeds(setDoc(doc(u1, 'farms', 'F1', 'state', 'main'), { calc: { kw_2: null } }, M)));
await t('state with an unknown field is refused', assertFails(setDoc(doc(u1, 'farms', 'F1', 'state', 'main'), { evil: 1 }, M)));
await t('state doc other than main is refused', assertFails(setDoc(doc(u1, 'farms', 'F1', 'state', 'other'), { farmerId: 'F1' })));
await t('farmer edits own profile', assertSucceeds(setDoc(doc(u1, 'farms', 'F1'), { name: 'Juan D.', uid: 'u1', updated: 'z' }, M)));
await t('farmer cannot give the farm to another uid', assertFails(setDoc(doc(u1, 'farms', 'F1'), { uid: 'u2' }, M)));
await t('farmer cannot raise login generation', assertFails(setDoc(doc(u1, 'logins', '09170000001'), { farmId: 'F1', uid: 'u1', mobile: '09170000001', gen: 5 }, M)));
await t('farmer cannot list all farms', assertFails(getDocs(collection(u1, 'farms'))));

// big batch, like the first sync of a farm with many records
b = writeBatch(u1);
for (let i = 0; i < 400; i++) b.set(doc(u1, 'farms', 'F1', 'health', 'h' + i), { id: 'h' + i, farmerId: 'F1' }, M);
await t('farmer uploads 400 records in one batch', assertSucceeds(b.commit()));

// --- anonymous
await t('anonymous: look up one number', assertSucceeds(getDoc(doc(anon, 'logins', '09170000001'))));
await t('anonymous: cannot list numbers', assertFails(getDocs(collection(anon, 'logins'))));
await t('anonymous: cannot read a farm', assertFails(getDoc(doc(anon, 'farms', 'F1'))));
await t('anonymous: cannot read admins', assertFails(getDoc(doc(anon, 'admins', 'a1'))));
await t('anonymous: cannot list resets', assertFails(getDocs(collection(anon, 'resets'))));
await t('anonymous: cannot read farm state', assertFails(getDoc(doc(anon, 'farms', 'F1', 'state', 'main'))));
await t('anonymous: cannot run collection-group queries', assertFails(getDocs(collectionGroup(anon, 'sows'))));

// --- another farmer
b = writeBatch(u2);
b.set(doc(u2, 'farms', 'F2'), { id: 'F2', mobile: '09170000002', uid: 'u2', updated: 'x' }, M);
b.set(doc(u2, 'logins', '09170000002'), { farmId: 'F2', uid: 'u2', mobile: '09170000002' }, M);
await t('second farmer signs up', assertSucceeds(b.commit()));
await t('other farmer cannot read F1', assertFails(getDoc(doc(u2, 'farms', 'F1'))));
await t('other farmer cannot read F1 records/state', assertFails(getDoc(doc(u2, 'farms', 'F1', 'state', 'main'))));
await t('other farmer cannot write F1 records', assertFails(setDoc(doc(u2, 'farms', 'F1', 'sows', 'x'), { a: 1 })));
await t('other farmer cannot write F1 calculator', assertFails(setDoc(doc(u2, 'farms', 'F1', 'state', 'main'), { calc: {} }, M)));
await t('other farmer cannot register a farm on F1\'s number', assertFails(setDoc(doc(u2, 'farms', 'F9'), { id: 'F9', mobile: '09170000001', uid: 'u2' })));
await t('other farmer cannot repoint F1\'s number', assertFails(setDoc(doc(u2, 'logins', '09170000001'), { farmId: 'F2', uid: 'u2', mobile: '09170000001' }, M)));
await t('farmer cannot read admins entry of others / resets', assertFails(getDoc(doc(u2, 'admins', 'a1'))));

// --- admin
await t('admin checks own admins entry', assertSucceeds(getDoc(doc(adm, 'admins', 'a1'))));
await t('admin lists all farms', assertSucceeds(getDocs(collection(adm, 'farms'))));
await t('admin collection-group listeners (records + state)', assertSucceeds(Promise.all(
  ['sows', 'breedings', 'litters', 'batches', 'health', 'state'].map((c) => getDocs(collectionGroup(adm, c))))));
await t('admin edits a farm\'s records and calculator', assertSucceeds(setDoc(doc(adm, 'farms', 'F1', 'state', 'main'), { calc: { kw_3: { id: 'kw_3' } } }, M)));
const secret = 'abc123';
b = writeBatch(adm);
b.set(doc(adm, 'logins', '09170000001'), { farmId: 'F1', gen: 1, mobile: '09170000001' }, M);
b.set(doc(adm, 'resets', '09170000001'), { farmId: 'F1', secret, by: 'a1', at: 'now' });
await t('admin resets a PIN (gen + secret)', assertSucceeds(b.commit()));
await t('farmer cannot read the reset secret', assertFails(getDoc(doc(u1, 'resets', '09170000001'))));

// --- PIN reset claim by the new account u3
function claim(dbx, uid, s) {
  const c = writeBatch(dbx);
  c.set(doc(dbx, 'farms', 'F1'), { uid, claim: s, updated: 'c' }, M);
  c.set(doc(dbx, 'logins', '09170000001'), { uid, farmId: 'F1', mobile: '09170000001' }, M);
  c.delete(doc(dbx, 'resets', '09170000001'));
  return c.commit();
}
await t('claim with the wrong PIN is refused', assertFails(claim(u2, 'u2', 'wrong')));
await t('claim with the right PIN takes the farm', assertSucceeds(claim(u3, 'u3', secret)));
await t('new account reads and writes the farm', assertSucceeds(setDoc(doc(u3, 'farms', 'F1', 'sows', 's2'), { id: 's2' }, M)));
await t('old account is locked out', assertFails(setDoc(doc(u1, 'farms', 'F1', 'sows', 's3'), { id: 's3' }, M)));
await t('new owner keeps editing profile (claim field untouched)', assertSucceeds(setDoc(doc(u3, 'farms', 'F1'), { name: 'Juan', uid: 'u3', updated: 'd' }, M)));

// --- admin deletes a farm: records, tombstone, pointer
await t('admin deletes a farm\'s records', assertSucceeds(deleteDoc(doc(adm, 'farms', 'F1', 'sows', 's1'))));
await t('farmer cannot delete the farm profile', assertFails(deleteDoc(doc(u3, 'farms', 'F1'))));
const d = writeBatch(adm);
d.set(doc(adm, 'farms', 'F2'), { id: 'F2', deleted: true, active: false, uid: null, mobile: '09170000002', updated: 'e' });
d.delete(doc(adm, 'logins', '09170000002')); d.delete(doc(adm, 'resets', '09170000002'));
await t('admin leaves a tombstone and removes the pointer', assertSucceeds(d.commit()));
await t('removed farmer cannot revive the farm', assertFails(setDoc(doc(u2, 'farms', 'F2'), { uid: 'u2', deleted: false }, M)));
await t('removed farmer cannot write records', assertFails(setDoc(doc(u2, 'farms', 'F2', 'sows', 'z'), { a: 1 })));
await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'farms', 'F1', 'state', 'main'), { legacyField: 1 }, { merge: true }); });
await t('an older field already in state does not block saves', assertSucceeds(setDoc(doc(u3, 'farms', 'F1', 'state', 'main'), { calc: { kw_9: { id: 'kw_9' } }, updated: 'q' }, M)));
await t('get of a missing farm is allowed (login check)', assertSucceeds(getDoc(doc(u1, 'farms', 'NOPE'))));

await env.cleanup();
console.log(out.join('\n')); console.log(`\n${out.length - fail} passed, ${fail} failed`);
process.exit(0);
