# Suggested Jira Sprint 3 backlog

Create these issues in your Jira project and use the exact returned Jira keys in commit messages.

| Suggested summary | Type | Priority | Acceptance criteria |
|---|---|---|---|
| Add AI-assisted neutral photo description | Story | Highest | Authorized admin/photographer can request description; fallback works when provider unavailable; no identity inference |
| Validate image uploads and size | Story | High | Only image MIME types accepted; files over 8 MB rejected; clear error shown |
| Add AI provider configuration and documentation | Task | High | API key loaded from environment; never committed |
| Test AI fallback and authorization | Task | High | Missing key, provider failure and unauthorized requests tested |
| Prepare architecture and quality-attribute report | Task | Medium | V1/V2 Mermaid diagrams reviewed against code |

Workflow required by assignment:
To Do → Analysis → In Progress → Review → Done
