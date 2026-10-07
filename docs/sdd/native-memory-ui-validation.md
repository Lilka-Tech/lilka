# Native memory UI validation

Date: 2026-10-04. Scope: native memory migration, phase 5 and desktop API.

## Automated verification

Run from the repository root:

```sh
bun test test/unit/client/lilka/memories test/unit/server/lilka/memories/native-memory-router.test.ts
bun run generate:ci
bun run typecheck
```

The UI/router suite passed ten tests. It covers principal navigation when empty, arbitrary nested paths, migration variant selection, private account partitioning, project sharing, optimistic revisions, rejected stale-account requests, initial editor hydration, preservation of unsaved drafts across refetch, and delayed mutation callbacks across account switches. Legacy per-agent optouts remain inspectable and require an explicit principal setting choice.

The generated tRPC contract and typecheck passed again after the final account-assertion review and DTO cleanup. CI and packaged Electron were not validated by this UI exercise.

## Browser execution observed

A Firefox headless session exercised the actual `NativeMemoryPanel`, `TRPCProvider`, Nest desktop routers, SQLite services and Markdown projection. The server used `createChatE2EServer` with `isolateServerRuntime`, the same isolated backend setup used by existing chat UI tests. A temporary Vite page mounted the panel directly; provider calls were mocked by the existing backend test infrastructure, while memory persistence and file synchronization were real.

Observed flows:

1. Create and save `memory.md`, confirm its body and title after readback and browser reload.
2. Disable principal injection and confirm the unchecked toggle after reload.
3. Create `workflows/browser.md`; confirm its folder and selectable record in the tree.
4. Move that record to `architecture/browser.md`; confirm the new folder after reload.
5. Reconcile files; create independent database and file edits from a shared base in the isolated fixture. Confirm the visible conflict, inspect both versions, choose the file version and read its body back through the editor. Pending updates returned to zero.
6. Delete a selected subfolder memory through the confirmation dialog. Confirm it leaves the tree while the principal remains selected; pending projection was shown until the worker reconciled.
7. Seed 107 active records and use Next to reach records beyond the first 100, including item 104. Principal remains selectable on both pages.
8. Switch to PROJECT with Harness sharing disabled. Confirm the shared principal remains readable and editable in SQLite, reconciliation is disabled, and changing its injection toggle succeeds independently of file sharing.

The tested browser sessions reported no console errors. Screenshots and snapshots were retained locally under ignored `output/playwright/native-memory/`; this durable record does not depend on retaining temporary identities or directories. Browser and isolated server processes were stopped after verification.

## Fixes discovered during validation and review

- Initial identity refresh cleared an already loaded principal without triggering another hydration when React Query reused the same object. The editor now hydrates after the identity refresh finishes; the DOM regression test checks this case.
- Private query keys originally omitted the account. Native UI requests now include an expected-principal assertion, which separates cached data and is checked against the server-selected account. It never selects an arbitrary private partition.
- Requests drafted before an account switch could otherwise reach the server under the new account. The API rejects a principal mismatch before migration and checks again after awaited preparation. UI mutation callbacks also check the local identity generation, preserving drafts even in an A → B → A switch.
- Principal context preview now includes the same identity assertion in its query key and server checks, preventing cached private context from being reused across accounts.
- A conflict comparison initially displayed literal newline escapes and portable metadata. It now presents the two memory bodies with normal line breaks.

## Repeating the browser flow

For full application navigation, start the existing isolated chat UI server:

```sh
bun run test/e2e/lilka/chat/server.ts
```

Use Firefox headless with the Playwright CLI. Open `http://localhost:5174/projects?view=settings&section=memory` for USER. PROJECT lives at `/projects/<project-id>/harness/resources/memories`. Obtain the project ID from the isolated server, and use only that server's records and data directory for fixtures.

Follow the eight observed flows above. Conflict fixtures must preserve the portable document identity, first establish a projected common base, then alter database and file independently before reconciliation. Pagination must include more than 100 active records. Stop the isolated server and browser afterward. This repeats memory behavior without touching the user's installation database or Harness.

## Bound tool dispatch follow-up

Native `memory_list/read/search/write/delete/move` now receive the server-owned project, task and run principal through the ToolSetBuilder direct and discovery argument transformation. Model-provided hidden principal is discarded. Traditional model, System 1, child/advisor runs and ACP requests carry the captured principal; reused ACP warm bridges bind the generation context and snapshot it before awaiting live resolution. USER tool assertions reject an account change before migration and again after migration, before storage mutation.

Validated with the six focused toolset, MemoryTools, ACP bridge/stream, subagent and advisor test files under `test/unit/server/lilka/modules`; 137 passed, one filesystem sandbox platform test skipped. Tests verify all six dispatched hidden IDs, forged principal replacement, and account A switching to B before dispatch or during awaited migration with zero writes. TypeScript validation also passed.

System 1 separately verified a request-captured account A against refreshed settings B: the toolset retains A and USER mutation rejects with zero writes. Its contract carries the generation principal explicitly.
