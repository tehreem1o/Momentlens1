// The only module that talks to the face-recognition service.
// Interface (both providers implement it):
//   ensureCollection(collectionId)
//   indexFaces(collectionId, jpegBytes, externalId)  -> { faces: [{ faceId, box }], unindexed: [box] }
//   searchFaces(collectionId, jpegBytes, threshold)  -> [{ faceId, externalId, similarity }]
// Boxes are { left, top, width, height } ratios (0 to 1), as Rekognition returns them.
//
// FACE_PROVIDER=rekognition uses Amazon Rekognition (needs AWS credentials and AWS_REGION).
// Anything else uses the mock provider, for local development and tests only. It never calls AWS.
const crypto = require('crypto');

function createRekognitionProvider() {
  const {
    RekognitionClient,
    CreateCollectionCommand,
    IndexFacesCommand,
    SearchFacesByImageCommand,
  } = require('@aws-sdk/client-rekognition');
  const client = new RekognitionClient({ region: process.env.AWS_REGION || 'us-east-1' });
  const toBox = (b) => ({ left: b.Left, top: b.Top, width: b.Width, height: b.Height });

  return {
    name: 'rekognition',

    async ensureCollection(collectionId) {
      try {
        await client.send(new CreateCollectionCommand({ CollectionId: collectionId }));
      } catch (err) {
        if (err.name !== 'ResourceAlreadyExistsException') throw err;
      }
    },

    async indexFaces(collectionId, bytes, externalId) {
      const out = await client.send(new IndexFacesCommand({
        CollectionId: collectionId,
        ExternalImageId: externalId,
        Image: { Bytes: bytes },
        MaxFaces: 100,
        QualityFilter: 'NONE', // index every face we can, so more faces are matchable
      }));
      return {
        faces: (out.FaceRecords || []).map((r) => ({ faceId: r.Face.FaceId, box: toBox(r.FaceDetail.BoundingBox) })),
        // Faces that were detected but not indexed are still blurred, so no face is left sharp.
        unindexed: (out.UnindexedFaces || []).map((u) => toBox(u.FaceDetail.BoundingBox)),
      };
    },

    async searchFaces(collectionId, bytes, threshold) {
      const out = await client.send(new SearchFacesByImageCommand({
        CollectionId: collectionId,
        Image: { Bytes: bytes },
        FaceMatchThreshold: threshold,
        MaxFaces: 100,
      }));
      return (out.FaceMatches || []).map((m) => ({
        faceId: m.Face.FaceId,
        externalId: m.Face.ExternalImageId,
        similarity: m.Similarity,
      }));
    },
  };
}

function createMockProvider() {
  const collections = new Map(); // collectionId -> [{ faceId, externalId }]
  return {
    name: 'mock',

    async ensureCollection(collectionId) {
      if (!collections.has(collectionId)) collections.set(collectionId, []);
    },

    // Pretends every photo has one face in the centre, so the blur pipeline can be exercised.
    async indexFaces(collectionId, _bytes, externalId) {
      // MOCK_DELAY_MS keeps a photo in 'processing' for tests (dev and test only).
      if (process.env.MOCK_DELAY_MS) await new Promise((r) => setTimeout(r, Number(process.env.MOCK_DELAY_MS)));
      if (process.env.MOCK_FAIL === '1') throw new Error('Simulated face-service outage');
      const faceId = `mock-${crypto.createHash('sha1').update(externalId).digest('hex').slice(0, 16)}`;
      collections.get(collectionId)?.push({ faceId, externalId });
      return { faces: [{ faceId, box: { left: 0.35, top: 0.2, width: 0.3, height: 0.4 } }], unindexed: [] };
    },

    // Matches nothing unless MOCK_MATCH_ALL=1, which makes every indexed face match (dev only).
    async searchFaces(collectionId) {
      if (process.env.MOCK_MATCH_ALL !== '1') return [];
      return (collections.get(collectionId) || []).map((f) => ({ ...f, similarity: 99 }));
    },
  };
}

let provider = null;
function getFaceService() {
  if (!provider) {
    provider = process.env.FACE_PROVIDER === 'rekognition' ? createRekognitionProvider() : createMockProvider();
    console.log(`Face provider: ${provider.name}`);
  }
  return provider;
}

module.exports = { getFaceService };
