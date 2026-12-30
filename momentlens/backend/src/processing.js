// Background AI pipeline (V2-02, V2-03) and Find My Photos matching (V2-05).
// Status flow: pending -> processing -> ready | failed. Failed photos are never published.
// The album is never opened by this code. Only an Admin action does that (V1-06, V2-01).
const fsp = require('fs/promises');
const { data, save, id } = require('./db');
const { storedPath } = require('./storage');
const imaging = require('./imaging');
const { getFaceService } = require('./faceService');

const MAX_ATTEMPTS = 3;
const MAX_BYTES = 5 * 1024 * 1024; // Rekognition byte-image limit
const MATCH_THRESHOLD = Number(process.env.FACE_MATCH_THRESHOLD) || 90;

const find = (list, key, value) => list.find((item) => item[key] === value);
const coded = (code, message) => Object.assign(new Error(message), { code });

// ----- queue (single worker, in-process) -----
const queue = [];
let working = false;

function enqueue(photoId) {
  if (!queue.includes(photoId)) queue.push(photoId);
  pump();
}

async function pump() {
  if (working) return;
  working = true;
  while (queue.length) {
    const photoId = queue.shift();
    await processPhoto(photoId).catch((err) => console.error('Processing error', photoId, err));
  }
  working = false;
}

// Re-queues photos that were waiting or running when the server last stopped.
function recover() {
  for (const p of data.photos) {
    if (p.processingStatus === 'pending' || p.processingStatus === 'processing') enqueue(p.id);
  }
}

// ----- collections: one Rekognition collection per event, so matching never crosses events -----
const readyCollections = new Set();
async function collectionFor(event) {
  if (!event.faceCollectionId) {
    event.faceCollectionId = `momentlens-${event.id}`;
    save();
  }
  if (!readyCollections.has(event.faceCollectionId)) {
    await getFaceService().ensureCollection(event.faceCollectionId);
    readyCollections.add(event.faceCollectionId);
  }
  return event.faceCollectionId;
}

// ----- the pipeline -----
async function processPhoto(photoId) {
  const photo = find(data.photos, 'id', photoId);
  if (!photo || photo.processingStatus === 'ready' || photo.processingStatus === 'failed') return;

  photo.processingStatus = 'processing';
  save();

  try {
    const event = find(data.events, 'id', photo.eventId);
    const bytes = await fsp.readFile(storedPath('originals', photo.originalFile));
    if (bytes.length > MAX_BYTES) throw coded('IMAGE_TOO_LARGE', 'Image is too large for face processing.');

    const collectionId = await collectionFor(event);
    const result = await getFaceService().indexFaces(collectionId, bytes, photo.id);

    // Replace any earlier face rows for this photo (for example after a retry).
    data.faceRecords = data.faceRecords.filter((r) => r.photoId !== photo.id);
    for (const f of result.faces) {
      data.faceRecords.push({ id: id(), photoId: photo.id, eventId: photo.eventId, faceId: f.faceId, box: f.box });
    }
    for (const box of result.unindexed) {
      data.faceRecords.push({ id: id(), photoId: photo.id, eventId: photo.eventId, faceId: null, box });
    }

    // Public variant (V2-04): every detected face is blurred. This is what unmatched viewers and Admin see.
    const allBoxes = [...result.faces.map((f) => f.box), ...result.unindexed];
    const publicJpeg = await imaging.blurRegions(bytes, allBoxes);
    const publicFile = `${photo.id}-public.jpg`;
    await fsp.writeFile(storedPath('variants', publicFile), publicJpeg);

    photo.faceCount = allBoxes.length;
    photo.publicVariant = publicFile;
    photo.processingStatus = 'ready';
    photo.processingError = null;
    save();
  } catch (err) {
    photo.processingAttempts += 1;
    photo.processingError = err.code || 'AI_UNAVAILABLE';
    const permanent = err.code === 'IMAGE_TOO_LARGE';
    if (!permanent && photo.processingAttempts < MAX_ATTEMPTS) {
      photo.processingStatus = 'pending';
      save();
      setTimeout(() => enqueue(photo.id), 2000 * photo.processingAttempts);
    } else {
      photo.processingStatus = 'failed';
      save();
    }
  }
}

// ----- subject variant (V2-04): the matched viewer's own face stays sharp, every other face is blurred -----
async function subjectVariant(photo, keepFaceIds) {
  const original = await fsp.readFile(storedPath('originals', photo.originalFile));
  const blurBoxes = data.faceRecords
    .filter((r) => r.photoId === photo.id && (!r.faceId || !keepFaceIds.includes(r.faceId)))
    .map((r) => r.box);
  return imaging.blurRegions(original, blurBoxes);
}

// ----- Find My Photos (V2-05): compare the Guest's reference photos with faces in THIS event only -----
async function findMatches(event, userId) {
  const refs = data.referencePhotos.filter((r) => r.eventId === event.id && r.userId === userId);
  if (!refs.length) throw coded('NO_REFERENCE', 'Add a reference photo for this event first.');
  if (!event.faceCollectionId) return { matchedPhotos: 0 };

  const found = new Map(); // photoId -> Set of matching faceIds
  for (const ref of refs) {
    const bytes = await fsp.readFile(storedPath('references', ref.filename));
    const matches = await getFaceService().searchFaces(event.faceCollectionId, bytes, MATCH_THRESHOLD);
    for (const m of matches) {
      const photo = find(data.photos, 'id', m.externalId);
      // Event isolation and privacy: only ready, publishable photos of this event can match.
      if (!photo || photo.eventId !== event.id) continue;
      if (photo.processingStatus !== 'ready' || photo.doNotPublish) continue;
      if (!found.has(photo.id)) found.set(photo.id, new Set());
      found.get(photo.id).add(m.faceId);
    }
  }

  // Replace this Guest's earlier results for this event.
  data.viewerMatches = data.viewerMatches.filter((v) => !(v.eventId === event.id && v.userId === userId));
  for (const [photoId, faceIds] of found) {
    data.viewerMatches.push({ id: id(), eventId: event.id, userId, photoId, faceIds: [...faceIds] });
  }
  save();
  return { matchedPhotos: found.size };
}

module.exports = { enqueue, recover, subjectVariant, findMatches, processPhoto };
