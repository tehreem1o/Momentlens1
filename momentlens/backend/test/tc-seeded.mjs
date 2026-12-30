// Seeded test for TC-01 (PROCESSING photo hidden) and TC-07 (readiness exactly 1/1/1/1), plus TC-02 and TC-03.
// Phase 1: real uploads on a normal server. Then the database is edited so one photo is 'processing',
// one 'pending', one 'failed'. Phase 2: restart with MOCK_DELAY_MS so the processing photo stays processing.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const sharp = createRequire(new URL('../package.json', import.meta.url))('sharp');

const PORT = 4301, BASE = `http://localhost:${PORT}`;
const DB = '/tmp/seed-tc.json', UP = '/tmp/seed-tc-u';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = [];
const rec = (id, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}  ${detail}`); };

const W = 400, H = 300, raw = Buffer.alloc(W * H * 3);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = ((x >> 1) + (y >> 1)) % 2 ? 255 : 0; const i = (y * W + x) * 3; raw[i] = raw[i+1] = raw[i+2] = v; }
const png = await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
const photoForm = (extra = {}) => { const f = new FormData(); f.append('photo', new Blob([png], { type: 'image/png' }), 'p.png'); for (const [k, v] of Object.entries(extra)) f.append(k, String(v)); return f; };
async function call(method, path, { token, json, form } = {}) {
  const headers = {}; if (token) headers.Authorization = `Bearer ${token}`;
  let body; if (form) body = form; else if (json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  const r = await fetch(BASE + path, { method, headers, body });
  const buf = Buffer.from(await r.arrayBuffer());
  const isJson = (r.headers.get('content-type') || '').includes('json') && buf.length;
  return { status: r.status, buf, json: isJson ? JSON.parse(buf) : null };
}
async function waitFor(fn, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(200); } return null; }
function startServer(extraEnv) {
  const p = spawn(process.execPath, ['src/server.js'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, DB_FILE: DB, UPLOAD_DIR: UP, PORT: String(PORT), ...extraEnv },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  return p;
}
async function waitUp() { return waitFor(async () => { try { await fetch(BASE + '/api/me'); return true; } catch { return false; } }, 10000); }
const stop = (p) => new Promise(res => { p.on('exit', res); p.kill('SIGTERM'); });

// ---------- Phase 1: real uploads ----------
fs.rmSync(DB, { force: true }); fs.rmSync(UP, { recursive: true, force: true });
let s1 = startServer({ MOCK_MATCH_ALL: '1' });
await waitUp();
const email = (n) => `${n}${Math.random().toString(36).slice(2, 7)}@x.com`;
const acc = {};
for (const n of ['Admin', 'Guest', 'Guest2']) {
  const e = email(n.toLowerCase());
  acc[n] = (await call('POST', '/api/auth/register', { json: { name: n, email: e, password: 'password123' } })).json;
}
const ev = (await call('POST', '/api/events', { token: acc.Admin.token, json: { name: 'Seeded', approval: 'manual', venue: { lat: 24.86, lng: 67.0, radiusM: 200 } } })).json;
const E = ev.id;
const gInv = (await call('POST', `/api/events/${E}/invitations`, { token: acc.Admin.token, json: { role: 'guest' } })).json.code;
await call('POST', '/api/join', { token: acc.Guest.token, json: { code: gInv } });
await call('POST', '/api/join', { token: acc.Guest2.token, json: { code: gInv } });
const members = (await call('GET', `/api/events/${E}/members`, { token: acc.Admin.token })).json;
for (const m of members) if (m.role !== 'admin') await call('POST', `/api/events/${E}/members/${m.userId}/approve`, { token: acc.Admin.token });

// Upload four photos in this order: ready, failed, processing, pending.
const ids = [];
for (let i = 0; i < 4; i++) {
  const up = await call('POST', `/api/events/${E}/photos`, { token: acc.Guest.token, form: photoForm({ checkinCode: ev.checkinCode }) });
  ids.push(up.json.id);
  await waitFor(async () => (await call('GET', `/api/events/${E}/my-uploads`, { token: acc.Guest.token })).json.find(p => p.id === up.json.id && p.processingStatus === 'ready'));
}
await stop(s1);

// ---------- Seed the states in the database ----------
const db = JSON.parse(fs.readFileSync(DB, 'utf8'));
const [R, F, PR, PN] = ids.map(id => db.photos.find(p => p.id === id));
Object.assign(F, { processingStatus: 'failed', processingAttempts: 3, processingError: 'AI_UNAVAILABLE', publicVariant: null, faceCount: 0 });
Object.assign(PR, { processingStatus: 'processing', processingAttempts: 0, processingError: null, publicVariant: null, faceCount: 0 });
Object.assign(PN, { processingStatus: 'pending', processingAttempts: 0, processingError: null, publicVariant: null, faceCount: 0 });
db.faceRecords = db.faceRecords.filter(r => ![F.id, PR.id, PN.id].includes(r.photoId));
db.viewerMatches = [];
fs.writeFileSync(DB, JSON.stringify(db, null, 2));
console.log(`seeded: ready=${R.id.slice(0,8)} failed=${F.id.slice(0,8)} processing=${PR.id.slice(0,8)} pending=${PN.id.slice(0,8)}`);

// ---------- Phase 2: restart; processing photo stays processing (MOCK_DELAY_MS) ----------
const s2 = startServer({ MOCK_MATCH_ALL: '1', MOCK_DELAY_MS: '600000' });
await waitUp();
await sleep(500); // let recovery start the queue

const admin = acc.Admin.token, guest = acc.Guest.token, guest2 = acc.Guest2.token;
const prStatus = (await call('GET', `/api/events/${E}/my-uploads`, { token: guest })).json.find(p => p.id === PR.id)?.processingStatus;
rec('seed-check', prStatus === 'processing', `processing photo status after restart=${prStatus}`);

await call('POST', `/api/events/${E}/album`, { token: admin, json: { open: true } });
const g2List = (await call('GET', `/api/events/${E}/photos`, { token: guest2 })).json;
const g2Ids = g2List.map(p => p.id);

// TC-01: photo in PROCESSING (and the pending one) is hidden from Guests
rec('TC-01', prStatus === 'processing' && !g2Ids.includes(PR.id) && !g2Ids.includes(PN.id),
    `guest list ids=${g2List.length}; processing photo hidden=${!g2Ids.includes(PR.id)}, pending photo hidden=${!g2Ids.includes(PN.id)}`);

// TC-02: ready photo visible and served as a public variant
const v = await call('GET', `/api/photos/${R.id}/variant`, { token: guest2 });
rec('TC-02', g2Ids.includes(R.id) && v.status === 200, `ready photo visible=${g2Ids.includes(R.id)}, variant status=${v.status}`);

// TC-03: failed photo excluded from Guests; Admin gets a warning
const open = await call('POST', `/api/events/${E}/album`, { token: admin, json: { open: true } });
const warn = open.json.warnings.some(w => /failed/i.test(w));
rec('TC-03', !g2Ids.includes(F.id) && warn, `failed photo excluded=${!g2Ids.includes(F.id)}, admin warning=${warn}`);

// TC-07: exact readiness summary 1 ready, 1 processing, 1 failed, 1 pending
const rd = (await call('GET', `/api/events/${E}/readiness`, { token: admin })).json.summary;
rec('TC-07', rd.total === 4 && rd.ready === 1 && rd.processing === 1 && rd.failed === 1 && rd.pending === 1,
    `total=${rd.total} ready=${rd.ready} processing=${rd.processing} failed=${rd.failed} pending=${rd.pending}`);

await stop(s2);
fs.rmSync(DB, { force: true }); fs.rmSync(UP, { recursive: true, force: true });
console.log(`\nTOTAL ${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
