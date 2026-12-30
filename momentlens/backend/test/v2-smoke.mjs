import { createRequire } from 'node:module';
// Run from the backend folder after starting the two servers below.
const sharp = createRequire(new URL('../package.json', import.meta.url))('sharp');
const A = 'http://localhost:4101', B = 'http://localhost:4102';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let pass = 0, total = 0;
const check = (label, ok, detail = '') => { total++; if (ok) pass++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? '  ' + detail : ''}`); };

// 400x300 checkerboard: very sharp detail, so blurring is easy to measure.
const W = 400, H = 300, raw = Buffer.alloc(W * H * 3);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const v = ((x >> 1) + (y >> 1)) % 2 ? 255 : 0; const i = (y * W + x) * 3; raw[i] = raw[i+1] = raw[i+2] = v;
}
const photoPng = await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
const photoBlob = () => new Blob([photoPng], { type: 'image/png' });

async function call(base, method, path, { token, json, form } = {}) {
  const headers = {}; if (token) headers.Authorization = `Bearer ${token}`;
  let body; if (form) body = form; else if (json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json); }
  const r = await fetch(base + path, { method, headers, body });
  const type = r.headers.get('content-type') || '';
  const buf = Buffer.from(await r.arrayBuffer());
  return { status: r.status, type, buf, json: type.includes('json') && buf.length ? JSON.parse(buf) : null };
}
const photoForm = (f = {}) => { const x = new FormData(); x.append('photo', photoBlob(), 'p.png'); for (const [k, v] of Object.entries(f)) x.append(k, String(v)); return x; };
async function waitFor(fn, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(200); } return null; }
const stdev = async (buf, region) => (await sharp(await sharp(buf).extract(region).toBuffer()).stats()).channels[0].stdev;
const CENTER = { left: 150, top: 70, width: 100, height: 100 }; // inside the mock face box

// ---------- Server A: full V2 flow ----------
const reg = async (name, email) => (await call(A, 'POST', '/api/auth/register', { json: { name, email, password: 'password123' } })).json;
const admin = await reg('Admin', 'a@x.com'), g1 = await reg('Guest1', 'g1@x.com'), g2 = await reg('Guest2', 'g2@x.com'), ph = await reg('Snap', 'p@x.com');
const AT = admin.token, G1 = g1.token, G2 = g2.token, PT = ph.token;

const ev = (await call(A, 'POST', '/api/events', { token: AT, json: { name: 'Wedding', approval: 'manual', venue: { lat: 24.86, lng: 67.0, radiusM: 200 } } })).json;
const E = ev.id;
const sub = (await call(A, 'POST', `/api/events/${E}/sub-events`, { token: AT, json: { name: 'Nikkah' } })).json;
const gInv = (await call(A, 'POST', `/api/events/${E}/invitations`, { token: AT, json: { role: 'guest' } })).json.code;
const pInv = (await call(A, 'POST', `/api/events/${E}/invitations`, { token: AT, json: { role: 'photographer' } })).json.code;
await call(A, 'POST', '/api/join', { token: G1, json: { code: gInv } });
await call(A, 'POST', '/api/join', { token: G2, json: { code: gInv } });
await call(A, 'POST', '/api/join', { token: PT, json: { code: pInv } });
const members = (await call(A, 'GET', `/api/events/${E}/members`, { token: AT })).json;
for (const m of members) if (m.role !== 'admin') await call(A, 'POST', `/api/events/${E}/members/${m.userId}/approve`, { token: AT });
const g1Id = members.find(m => m.name === 'Guest1').userId;

const up = await call(A, 'POST', `/api/events/${E}/photos`, { token: G1, form: photoForm({ checkinCode: ev.checkinCode, subEventId: sub.id }) });
check('guest upload accepted as pending (AI runs in background)', up.status === 201 && up.json.processingStatus === 'pending', `status=${up.json?.processingStatus}`);
const photoId = up.json.id;
const readyNow = await waitFor(async () => (await call(A, 'GET', `/api/events/${E}/my-uploads`, { token: G1 })).json.find(p => p.id === photoId && p.processingStatus === 'ready'));
check('photo reaches ready after background processing', !!readyNow);

const pup = await call(A, 'POST', `/api/events/${E}/photos`, { token: PT, form: photoForm() });
check('photographer upload accepted with no venue check', pup.status === 201);
const pPhoto = pup.json.id;
await waitFor(async () => (await call(A, 'GET', `/api/events/${E}/my-uploads`, { token: PT })).json.every(p => p.processingStatus === 'ready'));

check('photographer cannot browse album (403)', (await call(A, 'GET', `/api/events/${E}/photos`, { token: PT })).status === 403);
check('guest blocked while album closed', (await call(A, 'GET', `/api/events/${E}/photos`, { token: G1 })).status === 403);
check('guest cannot find-my-photos while album closed', (await call(A, 'POST', `/api/events/${E}/find-my-photos`, { token: G1 })).status === 403);

const open = await call(A, 'POST', `/api/events/${E}/album`, { token: AT, json: { open: true } });
check('admin opens album; response carries readiness summary (AC7)', open.json.albumOpen === true && open.json.summary.ready === 2, JSON.stringify(open.json.summary));
check('opening does not wait for AI (no warnings when all ready)', open.json.warnings.length === 0);

const list1 = (await call(A, 'GET', `/api/events/${E}/photos`, { token: G1 })).json;
check('guest sees only ready photos (2)', list1.length === 2, `count=${list1.length}`);

const vG = await call(A, 'GET', `/api/photos/${photoId}/variant`, { token: G2 });
check('unmatched guest gets a JPEG public variant', vG.status === 200 && vG.buf[0] === 0xff && vG.buf[1] === 0xd8);
const sdPublic = await stdev(vG.buf, CENTER);
check('public variant: face region is blurred (stdev drops hard)', sdPublic < 15, `stdev=${sdPublic.toFixed(1)}`);

const vAdmin = await call(A, 'GET', `/api/photos/${photoId}/variant`, { token: AT });
check('admin receives public (blurred) variant, not original', vAdmin.status === 200 && (await stdev(vAdmin.buf, CENTER)) < 15);
check('no endpoint serves the original (/file gone)', (await call(A, 'GET', `/api/photos/${photoId}/file`, { token: AT })).status === 404);
check('photographer cannot fetch any variant (404)', (await call(A, 'GET', `/api/photos/${photoId}/variant`, { token: PT })).status === 404);

// Find My Photos: needs a reference photo (V1-10 limit and event scope)
check('find-my-photos without reference photo rejected', (await call(A, 'POST', `/api/events/${E}/find-my-photos`, { token: G1 })).status === 400);
const ref = await call(A, 'POST', `/api/events/${E}/reference-photos`, { token: G1, form: photoForm() });
check('guest uploads reference photo', ref.status === 201);
const fm = await call(A, 'POST', `/api/events/${E}/find-my-photos`, { token: G1 });
check('find-my-photos returns matches for this event', fm.status === 200 && fm.json.matchedPhotos === 2, JSON.stringify(fm.json));
const matchedOnly = (await call(A, 'GET', `/api/events/${E}/photos?matched=1`, { token: G1 })).json;
check('matched filter returns matched photos for Guest1', matchedOnly.length === 2);
const vMatch = await call(A, 'GET', `/api/photos/${photoId}/variant`, { token: G1 });
const sdSubject = await stdev(vMatch.buf, CENTER);
check('subject variant: matched viewer keeps own face sharp', sdSubject > 0.7 * (await stdev(photoPng, CENTER)), `subject=${sdSubject.toFixed(1)}`);
const vOther = await call(A, 'GET', `/api/photos/${photoId}/variant`, { token: G2 });
check('other guest still gets blurred version of same photo', (await stdev(vOther.buf, CENTER)) < 15);

check('admin sets Do Not Publish', (await call(A, 'PATCH', `/api/photos/${photoId}`, { token: AT, json: { doNotPublish: true } })).status === 200);
check('DNP photo hidden from guest list', (await call(A, 'GET', `/api/events/${E}/photos`, { token: G2 })).json.every(p => p.id !== photoId));
check('DNP photo variant blocked for guest (404)', (await call(A, 'GET', `/api/photos/${photoId}/variant`, { token: G2 })).status === 404);
const rd = (await call(A, 'GET', `/api/events/${E}/readiness`, { token: AT })).json;
check('readiness summary for admin', rd.summary.ready === 2 && rd.summary.doNotPublish === 1, JSON.stringify(rd.summary));
check('guest cannot read readiness (403)', (await call(A, 'GET', `/api/events/${E}/readiness`, { token: G2 })).status === 403);
await call(A, 'POST', `/api/events/${E}/album`, { token: AT, json: { open: false } });
check('admin closes album: find-my-photos blocked again', (await call(A, 'POST', `/api/events/${E}/find-my-photos`, { token: G1 })).status === 403);
check('admin closes album: guest blocked', (await call(A, 'GET', `/api/events/${E}/photos`, { token: G1 })).status === 403);

// Event isolation: a second event with the same guest must not see the first event's photos
const ev2 = (await call(A, 'POST', '/api/events', { token: AT, json: { name: 'Walima' } })).json;
const inv2 = (await call(A, 'POST', `/api/events/${ev2.id}/invitations`, { token: AT, json: { role: 'guest' } })).json.code;
await call(A, 'POST', '/api/join', { token: G1, json: { code: inv2 } });
const ev2Members = (await call(A, 'GET', `/api/events/${ev2.id}/members`, { token: AT })).json;
await call(A, 'POST', `/api/events/${ev2.id}/members/${g1Id}/approve`, { token: AT });
await call(A, 'POST', `/api/events/${ev2.id}/album`, { token: AT, json: { open: true } });
check('event isolation: other event album has no photos from event 1', (await call(A, 'GET', `/api/events/${ev2.id}/photos`, { token: G1 })).json.length === 0);
check('event isolation: event-1 reference photo is not used in event 2 (no reference there)', (await call(A, 'POST', `/api/events/${ev2.id}/find-my-photos`, { token: G1 })).status === 400);

// ---------- Server B: failure path ----------
const regB = async (name, email) => (await call(B, 'POST', '/api/auth/register', { json: { name, email, password: 'password123' } })).json;
const bAdmin = await regB('Admin', 'ba@x.com'), bGuest = await regB('Guest', 'bg@x.com');
const bEv = (await call(B, 'POST', '/api/events', { token: bAdmin.token, json: { name: 'Fail test' } })).json;
const bInv = (await call(B, 'POST', `/api/events/${bEv.id}/invitations`, { token: bAdmin.token, json: { role: 'guest' } })).json.code;
await call(B, 'POST', '/api/join', { token: bGuest.token, json: { code: bInv } });
const bm = (await call(B, 'GET', `/api/events/${bEv.id}/members`, { token: bAdmin.token })).json.find(m => m.name === 'Guest');
await call(B, 'POST', `/api/events/${bEv.id}/members/${bm.userId}/approve`, { token: bAdmin.token });
const bUp = await call(B, 'POST', `/api/events/${bEv.id}/photos`, { token: bGuest.token, form: photoForm({ checkinCode: bEv.checkinCode }) });
const failedRow = await waitFor(async () => (await call(B, 'GET', `/api/events/${bEv.id}/my-uploads`, { token: bGuest.token })).json.find(p => p.id === bUp.json.id && p.processingStatus === 'failed'), 30000);
check('AI outage: photo ends as failed after retries (upload itself succeeded)', bUp.status === 201 && !!failedRow, failedRow ? `error=${failedRow.processingError}` : '');
await call(B, 'POST', `/api/events/${bEv.id}/album`, { token: bAdmin.token, json: { open: true } });
const bRead = (await call(B, 'GET', `/api/events/${bEv.id}/readiness`, { token: bAdmin.token })).json;
check('readiness reports the failed photo', bRead.summary.failed === 1 && bRead.warnings.length >= 1);
check('failed photo not shown to guest', (await call(B, 'GET', `/api/events/${bEv.id}/photos`, { token: bGuest.token })).json.length === 0);
check('failed photo variant not served', (await call(B, 'GET', `/api/photos/${bUp.json.id}/variant`, { token: bGuest.token })).status === 404);
const retry = await call(B, 'POST', `/api/photos/${bUp.json.id}/retry`, { token: bGuest.token });
check('retry resets a failed photo to pending', retry.status === 200 && retry.json.processingStatus === 'pending');

console.log(`\n${pass}/${total} checks passed`);
