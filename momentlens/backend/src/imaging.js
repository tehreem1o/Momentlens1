// Image handling with sharp: normalizing uploads and blurring face regions.
const sharp = require('sharp');

const MAX_SIDE = 2048;
const BLUR_SIGMA = 30;
const PAD = 0.15; // blur a little more than the face box so the whole face is covered

// Fixes EXIF rotation, strips metadata (including GPS), limits size. The result is the only copy we keep.
async function normalize(bytes) {
  return sharp(bytes)
    .rotate()
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
}

// boxes use Rekognition's ratio format: { left, top, width, height }, each 0 to 1.
async function blurRegions(jpeg, boxes) {
  if (!boxes.length) return jpeg;
  const { width: W, height: H } = await sharp(jpeg).metadata();
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const composites = [];

  for (const b of boxes) {
    const left = clamp(Math.floor((b.left - b.width * PAD) * W), 0, W - 1);
    const top = clamp(Math.floor((b.top - b.height * PAD) * H), 0, H - 1);
    const right = clamp(Math.ceil((b.left + b.width * (1 + PAD)) * W), left + 1, W);
    const bottom = clamp(Math.ceil((b.top + b.height * (1 + PAD)) * H), top + 1, H);
    const width = right - left;
    const height = bottom - top;
    const region = await sharp(jpeg).extract({ left, top, width, height }).blur(BLUR_SIGMA).toBuffer();
    composites.push({ input: region, left, top });
  }

  return sharp(jpeg).composite(composites).jpeg({ quality: 85 }).toBuffer();
}

module.exports = { normalize, blurRegions };
