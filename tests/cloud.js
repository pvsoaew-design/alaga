// Fake Firebase (Auth + Firestore) shared by several simulated phones.
// The app's own inline module code runs unchanged; only the CDN SDK files are swapped.
const fs = require('fs');
const path = require('path');
const http = require('http');

const APP_DIR = process.env.APP_DIR || path.join(__dirname, '..');

function makeCloud() {
  const C = {
    docs: new Map(),      // 'a/b/c/d' -> data
    users: new Map(),     // email -> {pass, uid}
    nextUid: 1,
    faults: {},           // tag -> {failWrites:n, firstSnapDelay:ms, offline:bool}
    writes: [],
  };
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  function deepMerge(a, b) {
    const out = isObj(a) ? { ...a } : {};
    for (const k in b) out[k] = isObj(b[k]) && isObj(out[k]) ? deepMerge(out[k], b[k]) : b[k];
    return out;
  }
  const clone = (o) => JSON.parse(JSON.stringify(o));
  C.op = async (tag, op, a) => {
    const f = C.faults[tag] || {};
    if (f.offline && op !== 'ping') throw { code: 'unavailable', message: 'offline' };
    switch (op) {
      case 'signUp': {
        if (C.users.has(a.email)) throw { code: 'auth/email-already-in-use' };
        const uid = 'u' + C.nextUid++;
        C.users.set(a.email, { pass: a.pass, uid });
        return uid;
      }
      case 'signIn': {
        const u = C.users.get(a.email);
        if (!u || u.pass !== a.pass) throw { code: 'auth/invalid-credential' };
        return u.uid;
      }
      case 'deleteUser': {
        for (const [e, u] of C.users) if (u.uid === a.uid) C.users.delete(e);
        return true;
      }
      case 'get': return C.docs.has(a.path) ? clone(C.docs.get(a.path)) : null;
      case 'list': {
        const pre = a.path + '/', depth = a.path.split('/').length + 1, out = [];
        for (const [p, d] of C.docs) if (p.startsWith(pre) && p.split('/').length === depth) out.push({ id: p.split('/').pop(), data: clone(d) });
        return out;
      }
      case 'group': {
        const out = [];
        for (const [p, d] of C.docs) { const s = p.split('/'); if (s[s.length - 2] === a.id) out.push({ id: s[s.length - 1], data: clone(d) }); }
        return out;
      }
      case 'commit': {
        if (f.failWrites > 0) { f.failWrites--; throw { code: 'unavailable', message: 'injected write failure' }; }
        for (const w of a.ops) {
          if (w.type === 'delete') C.docs.delete(w.path);
          else C.docs.set(w.path, w.merge ? deepMerge(C.docs.get(w.path), w.data) : clone(w.data));
          C.writes.push({ tag, path: w.path, t: Date.now() });
        }
        return true;
      }
      case 'faults': return f;
    }
    throw new Error('bad op ' + op);
  };
  return C;
}

// --- fake SDK modules served to the browser ---
const FAKE_APP = `export function initializeApp(c){ return {c}; }`;
const FAKE_AUTH = `
const K='__fakeauth';
let cur = null; try{ cur = JSON.parse(localStorage.getItem(K)); }catch(e){}
const subs = [];
function setCur(u){ cur = u; localStorage.setItem(K, JSON.stringify(u)); subs.forEach(f=>f(u)); }
export const browserLocalPersistence = {};
export function getAuth(){ return { get currentUser(){ return cur; } }; }
export function setPersistence(){ return Promise.resolve(); }
export function onAuthStateChanged(a, cb){ subs.push(cb); setTimeout(()=>cb(cur), 30); return ()=>{}; }
export async function createUserWithEmailAndPassword(a, email, pass){ const uid = await window.__fb('signUp',{email,pass}); setCur({uid}); return {user:{uid}}; }
export async function signInWithEmailAndPassword(a, email, pass){ const uid = await window.__fb('signIn',{email,pass}); setCur({uid}); return {user:{uid}}; }
export async function signOut(){ setCur(null); }
export async function deleteUser(u){ await window.__fb('deleteUser',{uid:u.uid}); setCur(null); }
`;
const FAKE_FS = `
const P = (segs)=>segs.join('/');
export function initializeFirestore(){ return {}; }
export function persistentLocalCache(){ return {}; }
export function persistentMultipleTabManager(){ return {}; }
export function doc(db, ...s){ return {kind:'doc', path:P(s), id:s[s.length-1]}; }
export function collection(db, ...s){ return {kind:'col', path:P(s)}; }
export function collectionGroup(db, id){ return {kind:'group', id}; }
export function where(f, op, v){ return {f, op, v}; }
export function query(base, w){ return {kind:'query', base, w}; }
function snapDocs(rows){ const docs = rows.map(r=>({id:r.id, ref:{kind:'doc', path:r.path}, data:()=>r.data})); return {docs, empty:!docs.length}; }
async function run(ref){
  if(ref.kind==='col'){ const r = await window.__fb('list',{path:ref.path}); return r.map(x=>({...x, path:ref.path+'/'+x.id})); }
  if(ref.kind==='group'){ return (await window.__fb('group',{id:ref.id})).map(x=>({...x,path:'?'})); }
  if(ref.kind==='query'){ const r = await run(ref.base); return r.filter(x=>x.data[ref.w.f]===ref.w.v); }
}
export async function getDoc(ref){ const d = await window.__fb('get',{path:ref.path}); return {id:ref.id, exists:()=>d!==null, data:()=>d}; }
export async function getDocs(ref){ return snapDocs(await run(ref)); }
let LID = 0;
export function onSnapshot(ref, cb, err){
  let last = null, stop = false, first = true;
  const id = ++LID;
  async function tick(){
    if(stop) return;
    try{
      const f = await window.__fb('faults',{});
      if(first && f.firstSnapDelay){ await new Promise(r=>setTimeout(r, f.firstSnapDelay)); }
      let snap, key;
      if(ref.kind==='doc'){ const d = await window.__fb('get',{path:ref.path}); key = JSON.stringify(d); snap = {id:ref.id, exists:()=>d!==null, data:()=>d}; }
      else { const rows = await run(ref); key = JSON.stringify(rows); snap = snapDocs(rows); }
      if(!stop && key !== last){ last = key; first = false; cb(snap); }
    }catch(e){ if(!stop && err){ err(e); stop = true; return; } }
    setTimeout(tick, 150);
  }
  tick();
  return ()=>{ stop = true; };
}
export function writeBatch(){
  const ops = [];
  return {
    set(ref, data, o){ ops.push({type:'set', path:ref.path, data:JSON.parse(JSON.stringify(data)), merge:!!(o&&o.merge)}); },
    delete(ref){ ops.push({type:'delete', path:ref.path}); },
    commit(){ return window.__fb('commit',{ops}); }
  };
}
`;

function serveApp(port) {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/') p = '/index.html';
    const f = path.join(APP_DIR, p);
    if (!f.startsWith(APP_DIR) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    const type = f.endsWith('.html') ? 'text/html' : f.endsWith('.jpg') ? 'image/jpeg' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.png') ? 'image/png' : f.endsWith('.webmanifest') ? 'application/manifest+json' : 'application/octet-stream';
    res.writeHead(200, { 'content-type': type });
    // a test can make the server look like a new version was deployed
    if (srv.htmlSuffix && f.endsWith('.html')) return res.end(fs.readFileSync(f, 'utf8') + srv.htmlSuffix);
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => srv.listen(port, () => r(srv)));
}

// Open a "phone": its own browser context (own localStorage) wired to the shared cloud.
async function phone(browser, cloud, tag, url, opts = {}) {
  const ctx = await browser.newContext(Object.assign({ viewport: opts.viewport || { width: 390, height: 844 }, deviceScaleFactor: opts.dpr || 1, serviceWorkers: opts.sw ? 'allow' : 'block' },
    opts.touch ? { hasTouch: true, isMobile: true } : {}));
  await ctx.exposeFunction('__fb', async (op, a) => {
    try { return await cloud.op(tag, op, a); } catch (e) { throw new Error(e.code || e.message || String(e)); }
  });
  await ctx.route('https://www.gstatic.com/firebasejs/**', (route) => {
    const f = cloud.faults[tag] || {};
    if (f.sdkBlocked) return route.abort();
    const u = route.request().url();
    const body = u.endsWith('firebase-app.js') ? FAKE_APP : u.endsWith('firebase-auth.js') ? FAKE_AUTH : FAKE_FS;
    route.fulfill({ status: 200, contentType: 'text/javascript', body, headers: { 'access-control-allow-origin': '*' } });
  });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => { page.errors.push(String(e)); console.log('PAGEERROR', tag, String(e)); });
  page.on('dialog', (d) => d.dismiss());
  await page.goto(url);
  return { ctx, page, tag };
}

module.exports = { makeCloud, serveApp, phone };
