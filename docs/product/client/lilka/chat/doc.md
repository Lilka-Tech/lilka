# chat

## Purpose
Conversation surface for interacting with a single agent or with an entire agency, with all threads persisted server-side.

## Responsibilities
- List the user's conversations grouped by recency
- Create a new conversation targeting an agent or agency
- Stream assistant responses token-by-token with tool-call folding
- Persist every turn (user + assistant + tool results) to the backend

## User Interactions
- Open the sidebar to pick an existing conversation or start a new one via `AgentAgencyPicker`
- Type a prompt in the composer; send with ⌘↵ / Ctrl+↵
- Collapse the sidebar to focus on the thread
- Agency conversations show an `AgencyFlowInline` strip at the top of the thread reflecting per-step progress

## User Stories
- "As a user I resume yesterday's chat on the same topic without losing context."
- "As a user I run an agency from chat and watch each agent hand off live."
