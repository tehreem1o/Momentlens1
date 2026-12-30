// Simple JSON-file persistence so the app runs without a database server.
// Swap for PostgreSQL later (Phase 2 Part 4B) if needed.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'db.json');
const EMPTY = {
  users: [],
  events: [],
  subEvents: [],
  memberships: [],
  invitations: [],
  photos: [],
  referencePhotos: [],
  faceRecords: [],   // V2: one row per detected face (faceId is null for faces Rekognition did not index)
  viewerMatches: [], // V2: Find My Photos results, per Guest, per event
};

function load() {
  try {
    return { ...structuredClone(EMPTY), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
  } catch (err) {
    if (err.code === 'ENOENT') return structuredClone(EMPTY);
    throw err; // do not silently overwrite a corrupt database file
  }
}

const data = load();

function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, FILE);
}

module.exports = { data, save, id: () => crypto.randomUUID() };
