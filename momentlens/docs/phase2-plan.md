# Phase 2 — AI Re-engineering Plan

## Part 4 — COTS / AI Component Selection

### AI service comparison (verify current pricing and terms before submission)
| Criteria | Google Gemini API | OpenAI API |
|---|---|---|
| Features | Multimodal image understanding and text generation | Multimodal image understanding and text generation |
| Cost / free tier | Model-dependent free usage may be available; check current pricing/limits | Usage-based pricing; check current pricing |
| Ease of use | REST/official JS SDK; simple image + prompt request | REST/official JS SDK; simple image + prompt request |
| Data privacy | Review current Google API data-use terms and region/retention settings | Review current OpenAI API data-use terms and retention controls |
| Documentation | Official Gemini API documentation | Official API documentation |
| Vendor support | Documentation, community and paid Google Cloud support options | Documentation, community and paid support options |

**Selected AI COTS:** Google Gemini API, using the official JavaScript SDK. It is integrated behind a server-side adapter and used for neutral, non-identifying photo descriptions. The API key remains on the server.

### Other components
| Component | Selection | Reason |
|---|---|---|
| Backend | Node.js + Express | Small REST API and simple integration |
| Database | MongoDB + Mongoose | Event, user and photo metadata |
| Authentication | JWT + bcrypt | Stateless API authentication and hashed passwords |
| Uploads | Multer | Multipart image upload handling |
| Frontend | React + Vite | Component-based interface and fast development |

### Risks and backup plans
- Gemini cost, quota or model changes: keep the AI call behind one adapter, set usage limits, monitor usage, and allow gallery/upload features to work without AI.
- AI provider outage: return a graceful fallback message; retry manually later.
- Privacy exposure: send only the selected photo, avoid identity prompts, obtain consent, and do not send Do Not Publish media to public sharing. A production version must enforce stricter data controls and review provider retention terms.
- MongoDB outage: configure backups and restore procedures; display service errors rather than silently losing uploads.
- Local file storage loss: production deployment should use durable private object storage and backups.

## Part 5 — Maintenance Process (IEEE/EIA 1219)

Two planned changes:
1. AI story: ML-11 — Add AI-assisted neutral photo description.
2. Non-AI story: ML-12 — Add image upload validation and size limit.

| IEEE 1219 phase | AI story ML-11 | Non-AI story ML-12 |
|---|---|---|
| Problem identification | Users need searchable context for event photos; manual descriptions take time. | Invalid or oversized uploads can fail or consume resources. |
| Analysis | Affected: `server/index.js`, `src/main.jsx`, `package.json`, `.env.example`; Photo metadata. | Affected: upload route and Multer configuration in `server/index.js`; upload form. |
| Design | Add a server-side Gemini adapter, neutral prompt, no identity inference, fallback when API unavailable. | Accept image MIME types only; enforce 8 MB limit; return clear error. |
| Implementation | Add `POST /api/photos/:id/describe`; store description; add AI Describe control. | Add Multer image filter and file-size limit. |
| System test | Test with key configured, key missing, provider failure, and unauthorized user. | Test valid image, non-image file, oversized file and missing file. |
| Acceptance test | Confirm authorized uploader can request a description and gallery works if AI fails. | Confirm invalid uploads are rejected and valid images appear in event gallery. |
| Delivery | Commit with Jira key and attach working-feature screenshot to Sprint 3 review. | Commit with Jira key and attach upload-validation test evidence. |

### Impact analysis — code-based initial assessment
- AI story: `server/index.js` (route, provider call, Photo model update), `src/main.jsx` (button and result display), `package.json` (Gemini SDK), `.env.example` (API configuration), MongoDB `Photo` collection (description field). No new screen; the gallery screen changes.
- Non-AI story: `server/index.js` (Multer storage/filter/limits and upload endpoint), `src/main.jsx` (file picker and upload feedback). No new database table; existing Photo collection is used.
- Correction / verification: these are the actual files and models in this starter. Claude Code must independently inspect the repository and the team must record any differences.

**Evidence note:** Jira transitions, commits, test runs, screenshots and sprint review must be captured from the team's actual execution. Do not present this plan as proof that those activities already happened.

## Part 6 — Quality Attributes and Architecture Recovery

### Recovered V1.0 architecture
The V1.0 diagram is in `architecture-v1.mmd`. It represents only modules present in this starter: React client, Express API, authentication middleware, event module, photo module, MongoDB collections and local upload storage.

### Four V2.0 quality attributes
1. **Security and privacy:** protect event photos, hash passwords, enforce roles, keep API keys server-side, obtain consent, and avoid identity inference.
2. **Reliability:** if Gemini is unavailable, photo upload and gallery functions must continue working.
3. **Performance:** keep AI requests separate from normal gallery loading; enforce upload size limits and monitor AI response time.
4. **Maintainability:** isolate AI-provider calls behind a small service boundary, keep routes modular, and document environment configuration.

### Planned V2.0 architecture
See `architecture-v2.mmd`. The AI adapter sits behind the Express API and accesses only the selected photo. Provider failure returns a fallback and does not block the gallery.

## Claude Code prompts required by assignment
1. `I want to add AI-assisted photo description. Do an impact analysis on this codebase: list the files, classes, database tables and screens that must change, and the risks.`
2. `Analyse this codebase and draw a Mermaid diagram of its architecture: layers, main modules and their dependencies. Only include what exists in the code.`

Record Claude Code output and the corrections made after reviewing it. Do not fabricate logs.

## Sprint 3 review / retrospective template
- Completed: [record actual completed Jira stories]
- AI feature demonstrated: [attach screenshot and test details]
- What went well: [team observation]
- What did not go well: [team observation]
- Improvement action: [owner + due date]

## Assumptions
- This is a newly created educational starter because no V1.0 repository was supplied.
- The first AI increment is neutral photo description, not face recognition or biometric identification.
- Actual Jira issue keys and evidence must be substituted by the group.
- Provider pricing and privacy terms must be checked on the submission date.
