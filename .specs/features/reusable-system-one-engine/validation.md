# Independent verification

**Verdict: PASS for the six acceptance criteria in `spec.md`.** This verdict covers the implementation and focused checks below; it does not claim deployment or user acceptance of visual layout.

| Criterion | Evidence |
|---|---|
| 1. All models and ACP selectable | `src/client/lilka/features/workshop/editors/agents/AgentRuntimeSection.tsx:43-58` reads the full model catalog and ACP providers. `test/unit/client/lilka/AgentRuntimeDecisionGraph.test.tsx:53-67` checks model and ACP selection. |
| 2. Engine only for typed choice | `src/client/lilka/features/workshop/editors/agents/AgentRuntimeSection.tsx:56-58,125-139` gates the selector on catalog `interactionKind`; `test/unit/client/lilka/AgentRuntimeDecisionGraph.test.tsx:76-80` checks that OpenCode Jev does not reveal it. |
| 3. Default executable Engine | `src/server/lilka/agents/domain/use-cases/create-agent.use-case.ts:124-139` attaches the seeded default and its graph to a new choice Agent. `src/server/lilka/agents/outbound/seed/decision-engine-migration.seed.ts:12-26` seeds the default. |
| 4. Engine edits and scope | `src/server/lilka/agents/inbound/routers/decision-engine.router.ts:51-80` checks revision, prevents editing the default and deleting a linked Engine, and propagates graph updates. `src/server/lilka/agents/domain/use-cases/create-agent.use-case.ts:126-130` and `update-agent.use-case.ts:104-112` enforce typed model and project scope. |
| 5. Compact Hooks and simulation | `src/client/lilka/features/hooks/ScopedHookConfiguration.tsx:166-177,215-244` names and collapses boundaries and phases; `src/client/lilka/features/hooks/HookActionEditor.tsx:142-165` explains replacement/composition and hides optional JSON; `ScopedHookConfiguration.tsx:326-342,462-465` exposes simulation on demand. Hook DOM tests pass. |
| 6. Portable attached Engine | `src/server/lilka/projects/domain/use-cases/build-project-snapshot.use-case.ts:95-97,275-276` exports metadata and graph; `apply-project-snapshot.use-case.ts:471-507` reconstructs the Engine and clears an obsolete link for a legacy graph. Marketplace export/import use `src/client/lilka/features/console/views/MarketView/marketplace-publication-artifacts.ts:64-87` and `src/server/lilka/agencies/domain/use-cases/import-marketplace-package.use-case.ts:426-468`. `test/unit/server/lilka/agents/ensure-portable-decision-engine.test.ts:7-21` checks reuse, changed graphs, project isolation and invalid names. |

## Gates and discrimination sensor

- `bun run typecheck`: PASS.
- Focused Bun suite (six files covering Runtime, Engine editor, Hooks, snapshot schema, Marketplace publication, portable Engine): **35 passed, 0 failed**.
- In a disposable Git worktree, changed `ensurePortableDecisionEngine` to reuse any same-name Engine regardless of graph. The unchanged portability test failed at `ensure-portable-decision-engine.test.ts:17`, proving the test distinguishes same-name/different-graph behavior. The worktree was removed. The real checkout was not mutated by the sensor.

## Limits

- No full end-to-end suite, production deployment, or user visual acceptance was independently verified in this pass.
- Standalone Engines with no Agent attachment are outside the approved spec and are not exported as separate Marketplace resources.
