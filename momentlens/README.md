# MomentLens: Version 2.0

Event photo management with AI face processing. Built from the Phase 1 V1 and V2 stories (V1-01 to V1-10, V2-01 to V2-05) and the Phase 2 component choices (Amazon Rekognition for AI).

## What V2 adds

| Story | What it does | Where |
| --- | --- | --- |
| V2-01 Publication readiness | Album readiness summary for Admin. Photos that are not ready stay hidden. Opening never waits for AI. Manual close is immediate. | `processing.js`, `GET /api/events/:id/readiness`, `POST /api/events/:id/album` |
| V2-02 AI for Guest uploads | After venue verification, the photo is stored, then processed in the background: faces detected and indexed per event. Upload returns at once. | `processing.js`, `faceService.js` |
| V2-03 AI for Photographer uploads | Same pipeline, with no venue check. Photographers stay write-only. | same |
| V2-04 Privacy variants | Unmatched viewers and Admin get the **public** copy (every face blurred). A matched Guest gets a **subject** copy (their own face sharp, others blurred). The original is never served. | `imaging.js`, `variant` endpoint |
| V2-05 Find My Photos | Guest's reference photos searched only within that event's Rekognition collection. Results limited to ready, publishable photos. | `findMatches()`, `find-my-photos` endpoint |

Phase 1 rules that still hold: Photographers cannot browse the album; invitations and venue verification are unchanged; Do Not Publish is always respected; no cross-event matching.

## Tech stack

| Layer | Choice |
| --- | --- |
| Mobile | React Native with Expo |
| Backend | Node.js with Express |
| AI service | Amazon Rekognition (`DetectFaces` is not called separately: `IndexFaces` returns indexed faces, and unindexed detections are also blurred) |
| Image processing | sharp (normalizes photos, removes EXIF and GPS data, blurs face regions) |
| Storage | JSON file for data and local folders for images. Phase 2 Part 4B planned RDS and S3; those are not built here. |

## Project layout

```
momentlens/
├── backend/
│   └── src/
│       ├── server.js        API routes (V1 and V2)
│       ├── processing.js    Background AI worker, subject variants, Find My Photos
│       ├── faceService.js   The only module that talks to Rekognition (plus a mock)
│       ├── imaging.js       sharp: normalize and blur
│       ├── storage.js       Image folders. Only variants/ can be served.
│       └── db.js            JSON persistence
└── mobile/                  Expo app
```

## Run it

### Backend (development, no AWS needed)

```bash
cd backend
npm install
npm start            # uses the mock face provider by default
```

The mock provider detects one centred face per photo and matches nothing (unless `MOCK_MATCH_ALL=1`). It exists to test the pipeline. It is not real face detection.

### Backend with Amazon Rekognition

1. Create an AWS account and an IAM user with only `rekognition:CreateCollection`, `rekognition:IndexFaces` and `rekognition:SearchFacesByImage`.
2. Set credentials in the environment (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`), plus `AWS_REGION` (for example `ap-south-1`).
3. Start with `FACE_PROVIDER=rekognition npm start`.
4. Turn on the AWS AI services opt-out policy before real event photos are sent (Phase 2, Part 4A.5).

### Mobile app

```bash
cd mobile
npx expo install --fix
npm install
```

Set `API_BASE` in `mobile/src/config.js` to your computer's LAN IP, then `npm start`.

## Privacy design

- Every detected face is blurred in the public copy, including faces Rekognition could not index (`UnindexedFaces`). No face is left sharp by accident.
- A subject copy keeps sharp **only** the faces that matched that viewer's reference photos. Everyone else in the photo stays blurred.
- Admin receives the public copy, so Admin never sees unblurred faces through the app.
- The original (normalized, metadata stripped) is stored on the server and has no route that serves it.
- Every Rekognition search runs in one event's collection (`momentlens-<eventId>`).
- A photo that fails processing is never published. The failure is reported to Admin and to the uploader, who can retry.

## Testing

Run the script in `backend/test/v2-smoke.mjs` against two servers:

```bash
DB_FILE=/tmp/a.json UPLOAD_DIR=/tmp/ua PORT=4101 MOCK_MATCH_ALL=1 npm start &
DB_FILE=/tmp/b.json UPLOAD_DIR=/tmp/ub PORT=4102 MOCK_FAIL=1 npm start &
node test/v2-smoke.mjs
```

Results from the last run:

- **Server A (mock, matches all):** 34 checks, all passing. Covers upload and background processing, readiness, album open and close, public and subject variants (blur measured on pixels), original never served, Find My Photos, Do Not Publish, event isolation, and every V1 role rule.
- **Server B (simulated AI outage):** photo ends `failed` after 3 attempts, is hidden from Guests, is reported in readiness, and can be retried.

**Not yet tested:** the Rekognition code path. It has no credentials in this build, so `faceService.js` (Rekognition) is written against the AWS SDK v3 API but has not been called. Run one real photo through it before relying on it.

The mobile screens were syntax-checked but not run on a device.

## Assumptions to confirm

- Phase 1 gives no numbers for limits. Current values: 5 events per Admin, 10 sub-events, 5 reference photos per event, venue radius 20 m to 5 km.
- A matched Guest's subject copy keeps **only that Guest's** matched faces sharp.
- Admin sees the public copy, not originals.
- Photos are processed one at a time in one worker. Fine for a student project. A real queue would be needed for many simultaneous events.
- Rekognition match threshold is 90% (`FACE_MATCH_THRESHOLD`). Phase 2 says to choose it from testing on event photos.

## Not done

- Theme from the Phase 2 screenshots (see the hand-off note). All colours are in `mobile/src/ui.js`, so the theme can be changed in one place.
- Amazon Cognito, RDS, S3 and SES from Phase 2 Part 4B. The app still uses its own login, JSON storage and local disk.
- Collection deletion when an event ends (Phase 2 risk control).
- Automated tests run by a CI job.
