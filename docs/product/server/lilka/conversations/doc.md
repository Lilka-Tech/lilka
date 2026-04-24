# conversations

## Purpose
Persist chat threads so users can resume sessions with any agent or agency without losing context.

## Responsibilities
- Create, list, rename, pin, and delete conversations
- Append messages (user / assistant / system / tool) to an existing conversation
- Store text, image, and file content parts for multimodal conversations
- Create immutable share snapshots and fork them into new conversations
- Enforce per-conversation message cap (2000) and per-field length limits

## Domain Rules
- A conversation targets either an `agent` or an `agency` (kind + targetId)
- Messages are persisted as JSON blob on the conversation entity (SQLite `simple-json`) and legacy string content is normalized on read
- `updatedAt` is always bumped on append so the sidebar can sort by recency
- Content/tool-call fields are bounded at the DTO level to prevent runaway storage
- Share resolution is paginated for long snapshots and forks are rate-limited per requester

## User Stories
- "As a user I pick up yesterday's chat exactly where I left off, including tool calls."
- "As a user I pin important conversations so they always surface at the top."
