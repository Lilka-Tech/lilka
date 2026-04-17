# LSP

## Purpose
Bridges the Code-mode editor in the frontend to real Language Server Protocol servers, so users get IDE-grade features (diagnostics, completions, hover, go-to-definition, rename, formatting) on files they edit inside Lilka workspaces.

## Responsibilities
- Spawn and supervise external language server processes (e.g., `typescript-language-server`) per workspace session
- Wire LSP stdio framing (`Content-Length` headers) to an in-memory session registry keyed by session id
- Expose a tRPC surface so the client can start, send, destroy, and subscribe to LSP sessions without touching OS processes directly
- Stream server-initiated LSP messages (diagnostics, notifications, responses) back to the client via tRPC subscriptions
- Tear down all running sessions on application shutdown to avoid orphaned child processes

## Domain Rules
- Each session wraps exactly one language server child process, identified by a generated UUID
- A session's `rootUri` is always a `file://` URL derived from the workspace root path
- Sending to or destroying a non-existent session is an error the client must handle
- Destroying a session removes listeners, sends `shutdown`/`exit`, then kills the process, even if the server did not ack
- The default language is `typescript` when none is supplied

## User Stories
- As a user, when I open a file in Code mode I see inline diagnostics from a real language server
- As a user, I can trigger completions, hover, and go-to-definition and receive live responses
- As a user, closing the editor cleans up the language server process on the backend
- As a platform operator, I can trust that language server processes do not leak across app restarts
