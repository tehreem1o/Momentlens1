// Where image files live on disk. Only the variants folder can ever be served to a viewer.
// originals/ holds the normalized full-resolution photo. It is never sent to any client.
const fs = require('fs');
const path = require('path');

const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads'));
const FOLDERS = ['tmp', 'originals', 'variants', 'references', 'profiles'];

for (const folder of FOLDERS) fs.mkdirSync(path.join(UPLOAD_DIR, folder), { recursive: true });

const storedPath = (folder, file) => {
  if (!FOLDERS.includes(folder)) throw new Error(`Unknown storage folder: ${folder}`);
  return path.join(UPLOAD_DIR, folder, path.basename(file));
};

const removeStored = (folder, file) => {
  if (file) fs.unlink(storedPath(folder, file), () => {});
};

module.exports = { UPLOAD_DIR, storedPath, removeStored };
