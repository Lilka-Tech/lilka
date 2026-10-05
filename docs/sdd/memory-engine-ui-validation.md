# Memory engine UI validation — 2026-10-05

## Verified locally

The UI was exercised with Firefox headless through Playwright CLI against actual React components, QueryClient, Nest/TRPC, and SQLite. The server used `isolateServerRuntime()` before importing the application; `LILKA_DATA_DIR`, database and cache pointed to a disposable runtime. No real account memories were copied or modified. The browser rendered `MemoryEnginePanel` and the existing `ImprovementsView`, using USER and PROJECT targets.

The provider was an HTTP fixture on loopback implementing OpenAI chat output. Its responses used the exact authorized facts in the versioned acceptance fixtures. The evaluator used an actual canonical agency with an explicit entry, operational step, final and fail terminals, frozen model and agent prompt. This is controlled integration evidence, not a measurement of real model quality.

Observed browser sequence:

1. USER showed its active engine and configuration, draft editor, migration preview, candidates, and no enabled file-sharing action.
2. An unconfigured executor returned a failed evaluation and kept **Propose activation** disabled.
3. Create a draft; set its extraction agency and local fixture model; save revision 2. Evaluate with `memory-engine-acceptance-2`: the candidate passed and **Propose activation** became enabled.
4. Propose activation. The existing Improvements page displayed the Memory engine proposal, owner, draft/evaluation references, acceptance report, executor snapshot and model provenance. The existing automatic-approval switch remained the only approval policy; it was off for this run.
5. Apply manually. The proposal became Applied (Pending 0 / Applied 1). Reload confirmed the USER binding selected its private customization and the draft was published. No candidates or real memories were emitted by evaluation.
6. Select the previous `system:user:v1` revision and create a rollback draft. It opened as a new draft; the active binding remained the customization. Restoring a revision follows evaluation/proposal rather than immediate activation.
7. Switch to PROJECT. The default project engine and project domain form appeared; USER drafts disappeared. Sharing remained disabled with pending work visible, consistent with Synchronize Harness off.
8. Review the configuration snapshot, confirm the standard engine, and observe a durable defaults checkpoint with `historyReplay:false`. A project domain named Release knowledge saved as revision 1.

The browser console had zero errors and one existing Vite optimize-dependencies warning during this run. One contract error was reproduced after activation: revision `executionBindings` was serialized as an array but the output DTO expected an object. The DTO was corrected and the full activation/read/rollback sequence repeated successfully. Applying a proposal also now invalidates the engine queries so the panel does not keep a stale binding until reload.

## Repeatable automated gates

Run from the repository root:

```sh
bun run generate:ci
bun run typecheck
bun test test/unit/client/lilka/memories test/unit/server/lilka/memories/domain/memory-engine-migration.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/tool-set-builder.adapter.test.ts
```

Observed gate: 44 tests passed, 172 assertions; the focused UI test covers 15 assertions. The UI test covers dirty-editor preservation across refetch, exact draft evaluation eligibility, CAS revisions, captured account identity, candidate discard assertions, and delayed A-account callbacks after switching to B. Migration tests use real SQLite/checkpoints and verify stale digest rejection, private scoped drafts, idempotence, custom/disabled configuration preservation and no history replay. A real SQLite canonical graph with three executable steps plus final/fail terminals remains non-customized; portable originProjectId ownership is accepted only when projectId does not designate a different project, and stage changes still require review. Tool-set tests include the five engine tools and capture trusted project/task/principal context while removing forged authority.

For interactive reproduction, follow the isolated-server procedure in `native-memory-ui-validation.md`, mount `MemoryEnginePanel` with the isolated settings principal, and mount `ImprovementsView` for the same scope. Seed only disposable Project/Provider/Model/Agency/Agent/Step records; retain final/fail terminals and use the application access resolver. A loopback synthetic provider can reproduce the UI approval flow without credentials. Run the Playwright CLI from a directory outside this repository if npm rejects the repository's nested override syntax.

## Limits

No Electron shell, production rollout, external Harness consumer, CI or paid provider was exercised by this UI run. Candidate retry/discard transaction behavior is covered by the runtime SQLite tests; the DOM test validates the UI's revision/principal payload. The browser session did not have an awaiting-resolution candidate or an external active.json conflict, so those UI controls remain automated-code coverage, not browser evidence. Existing automatic-approval policy was inspected and manual approval exercised; its automatic path is backend coverage rather than a browser observation here.
