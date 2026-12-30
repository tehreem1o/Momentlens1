// Runs the team's TC-01..07 and RT-01..07 scenarios against the Node/Express build.
// Needs two servers started first (see the commands printed by the runner).
import { createRequire } from 'node:module';
const sharp = createRequire(new URL('../package.json', import.meta.url))('sharp');
const A = 'http://localhost:4201', B = 'http://localhost:4202'; // A: mock matches, B: mock AI fails
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = [];
const rec = (id, ok, detail = '') => { results.push({ id, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}  ${detail}`); };

const W = 400, H = 300, raw = Buffer.alloc(W * H * 3);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = ((x >> 1) + (y >> 1)) % 2 ? 255 : 0; const i = (y * W + x) * 3; raw[i] = raw[i+1] = raw[i+2] = v; }
const png = await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
const photoForm = (extra = {}) => { const f = new FormData(); f.append('photo', new Blob([png], { type: 'image/png' }), 'p.png'); for (const [k, v] of Object.entries(extra)) f.append(k, String(v)); return f; };
async function call(base, method, path, { token, json, form } = {}) {
  const headers = {}; if (token) headers.Authorization = `Bearer ${token}`;
  let body; if (form) body = form; else if (json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  const r = await fetch(base + path, { method, headers, body });
  const buf = Buffer.from(await r.arrayBuffer());
  const isJson = (r.headers.get('content-type') || '').includes('json') && buf.length;
  return { status: r.status, json: isJson ? JSON.parse(buf) : null };
}
async function waitFor(fn, ms = 20000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(200); } return null; }
const reg = async (base, name) => (await call(base, 'POST', '/api/auth/register', { json: { name, email: `${name.toLowerCase()}${Math.random().toString(36).slice(2,7)}@x.com`, password: 'password123' } })).json;

// Event with admin, one guest, one photographer, all approved.
async function setup(base, tag) {
  const admin = await reg(base, `Admin${tag}`), guest = await reg(base, `Guest${tag}`), guest2 = await reg(base, `Other${tag}`), pg = await reg(base, `Snap${tag}`);
  const ev = (await call(base, 'POST', '/api/events', { token: admin.token, json: { name: `Event ${tag}`, approval: 'manual', venue: { lat: 24.86, lng: 67.0, radiusM: 200 } } })).json;
  const E = ev.id;
  const gInv = (await call(base, 'POST', `/api/events/${E}/invitations`, { token: admin.token, json: { role: 'guest' } })).json.code;
  const pInv = (await call(base, 'POST', `/api/events/${E}/invitations`, { token: admin.token, json: { role: 'photographer' } })).json.code;
  await call(base, 'POST', '/api/join', { token: guest.token, json: { code: gInv } });
  await call(base, 'POST', '/api/join', { token: guest2.token, json: { code: gInv } });
  await call(base, 'POST', '/api/join', { token: pg.token, json: { code: pInv } });
  const members = (await call(base, 'GET', `/api/events/${E}/members`, { token: admin.token })).json;
  for (const m of members) if (m.role !== 'admin') await call(base, 'POST', `/api/events/${E}/members/${m.userId}/approve`, { token: admin.token });
  return { admin: admin.token, guest: guest.token, guest2: guest2.token, pg: pg.token, E, checkin: ev.checkinCode, gInv, pInv, base };
}
const upload = (s, token) => call(s.base, 'POST', `/api/events/${s.E}/photos`, { token, form: photoForm({ checkinCode: s.checkin }) });
const isReady = (s, photoId, token) => waitFor(async () => (await call(s.base, 'GET', `/api/events/${s.E}/my-uploads`, { token })).json.find(p => p.id === photoId && p.processingStatus === 'ready'));

// ================= Server A (AI works) =================
const s = await setup(A, 'A');

// RT-01 Guest invitation grants Guest permissions only
const ev1 = await call(A, 'GET', `/api/events/${s.E}`, { token: s.guest });
rec('RT-01', ev1.json?.myRole === 'guest' && (await call(A, 'POST', `/api/events/${s.E}/invitations`, { token: s.guest, json: { role: 'guest' } })).status === 403,
    `role=${ev1.json?.myRole}; guest cannot create invitations (403)`);

// RT-02 Photographer invitation grants Photographer permissions only
const ev2 = await call(A, 'GET', `/api/events/${s.E}`, { token: s.pg });
const pgList = await call(A, 'GET', `/api/events/${s.E}/photos`, { token: s.pg });
rec('RT-02', ev2.json?.myRole === 'photographer' && pgList.status === 403, `role=${ev2.json?.myRole}; photographer cannot browse album (${pgList.status})`);

// RT-03 Valid invitation joins the event
const other = await reg(A, 'Joiner');
const join = await call(A, 'POST', '/api/join', { token: other.token, json: { code: s.gInv } });
rec('RT-03', join.status < 300 && join.json, `join status=${join.status}`);

// RT-04 Invalid invitation rejected with an error
const bad = await call(A, 'POST', '/api/join', { token: other.token, json: { code: 'ZZZZZZZZ' } });
rec('RT-04', bad.status >= 400, `invalid code status=${bad.status} ${bad.json?.error ?? ''}`);

// RT-05 Admin manually opens album
const open = await call(A, 'POST', `/api/events/${s.E}/album`, { token: s.admin, json: { open: true } });
const evOpen = await call(A, 'GET', `/api/events/${s.E}`, { token: s.admin });
rec('RT-05', open.status === 200 && evOpen.json.albumOpen === true, `albumOpen=${evOpen.json?.albumOpen}`);

// RT-06 Admin manually closes album
const close = await call(A, 'POST', `/api/events/${s.E}/album`, { token: s.admin, json: { open: false } });
const evClosed = await call(A, 'GET', `/api/events/${s.E}`, { token: s.admin });
rec('RT-06', close.status === 200 && evClosed.json.albumOpen === false, `albumOpen=${evClosed.json?.albumOpen}`);

// RT-07 Closed album denied to unauthorized access (Guest and Photographer)
const dG = await call(A, 'GET', `/api/events/${s.E}/photos`, { token: s.guest });
const dP = await call(A, 'GET', `/api/events/${s.E}/photos`, { token: s.pg });
rec('RT-07', dG.status === 403 && dP.status === 403, `guest=${dG.status}, photographer=${dP.status}`);

// TC-04 AI completion does not auto-open the album (album closed, photo becomes ready)
const u4 = await upload(s, s.guest);
const r4 = await isReady(s, u4.json.id, s.guest);
const e4 = (await call(A, 'GET', `/api/events/${s.E}`, { token: s.admin })).json;
rec('TC-04', !!r4 && e4.albumOpen === false, `photo ready=${!!r4}, albumOpen after AI=${e4.albumOpen}`);

// TC-01 Processing photo not visible to Guest (checked during processing, not forced)
const u1 = await upload(s, s.guest);
await call(A, 'POST', `/api/events/${s.E}/album`, { token: s.admin, json: { open: true } });
const seen = (await call(A, 'GET', `/api/events/${s.E}/photos`, { token: s.guest2 })).json.find(p => p.id === u1.json.id);
const st1 = (await call(A, 'GET', `/api/events/${s.E}/my-uploads`, { token: s.guest })).json.find(p => p.id === u1.json.id)?.processingStatus;
rec('TC-01', !seen || st1 === 'ready', `guest list has photo=${!!seen}, its status=${st1} (invariant: visible only when ready; a PROCESSING state was not forced)`);

// TC-02 Ready photo visible per privacy rules once album is open
await isReady(s, u1.json.id, s.guest);
const vis = (await call(A, 'GET', `/api/events/${s.E}/photos`, { token: s.guest2 })).json.find(p => p.id === u1.json.id);
const varG = await call(A, 'GET', `/api/photos/${u1.json.id}/variant`, { token: s.guest2 });
rec('TC-02', !!vis && varG.status === 200, `visible to guest=${!!vis}, variant status=${varG.status} (blurred public variant)`);

// TC-05 Album open, Admin closes: hidden immediately
const c5 = await call(A, 'POST', `/api/events/${s.E}/album`, { token: s.admin, json: { open: false } });
const g5 = await call(A, 'GET', `/api/events/${s.E}/photos`, { token: s.guest2 });
rec('TC-05', c5.status === 200 && g5.status === 403, `guest after close=${g5.status}`);

// TC-06 Bypass attempts blocked: guest cannot open album, cannot set DNP, cannot read readiness
const b1 = await call(A, 'POST', `/api/events/${s.E}/album`, { token: s.guest2, json: { open: true } });
const b2 = await call(A, 'PATCH', `/api/photos/${u1.json.id}`, { token: s.guest2, json: { doNotPublish: false } });
const b3 = await call(A, 'GET', `/api/events/${s.E}/readiness`, { token: s.guest2 });
rec('TC-06', b1.status === 403 && b2.status >= 400 && b3.status === 403, `open=${b1.status}, setDNP=${b2.status}, readiness=${b3.status}`);

// TC-07 Admin readiness summary (A has ready photos; exact 1/1/1/1 needs seeded states)
await call(A, 'POST', `/api/events/${s.E}/album`, { token: s.admin, json: { open: true } });
const rd = (await call(A, 'GET', `/api/events/${s.E}/readiness`, { token: s.admin })).json;
const sum = rd.summary;
rec('TC-07', sum.total === sum.ready + sum.pending + sum.processing + sum.failed && sum.ready >= 2,
    `total=${sum.total} ready=${sum.ready} pending=${sum.pending} processing=${sum.processing} failed=${sum.failed} (states sum to total; exact 1/1/1/1 not forced)`);

// ================= Server B (AI fails) =================
const sb = await setup(B, 'B');
const fb = await upload(sb, sb.guest);
await call(B, 'POST', `/api/events/${sb.E}/album`, { token: sb.admin, json: { open: true } });
const failed = await waitFor(async () => (await call(B, 'GET', `/api/events/${sb.E}/my-uploads`, { token: sb.guest })).json.find(p => p.id === fb.json.id && p.processingStatus === 'failed'));
const opened = await call(B, 'POST', `/api/events/${sb.E}/album`, { token: sb.admin, json: { open: true } });
const gl = (await call(B, 'GET', `/api/events/${sb.E}/photos`, { token: sb.guest2 })).json;
const warn = opened.json?.warnings?.some(w => /failed/i.test(w));
rec('TC-03', !!failed && !gl.some(p => p.id === fb.json.id) && warn,
    `failed=${!!failed}, excluded from guest list=${!gl.some(p => p.id === fb.json.id)}, admin warning=${!!warn}`);

console.log(`\nTOTAL ${results.filter(r => r.ok).length}/${results.length} passed`);
