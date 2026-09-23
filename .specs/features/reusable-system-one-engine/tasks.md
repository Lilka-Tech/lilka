# Tasks

## Execution Plan

### Phase 1

### T1: Record ownership and capability rules
Depends on: none
Where: .specs/STATE.md
Tests: Validate ADR and spec against runtime sources.
Gate: AD-028 and spec validator pass.

### Phase 2

### T2: Implement Engine catalog and Agent selection
Depends on: T1
Where: src/server/lilka/agents/agents.module.ts
Tests: Focused unit tests and API CRUD smoke.
Gate: Default Engine applies and linked Agent follows revisions.

### T3: Compact Hooks and execution UI
Depends on: T1
Where: src/client/lilka/features/hooks/ScopedHookConfiguration.tsx
Tests: Hook DOM and browser E2E tests.
Gate: Lifecycle events discoverable and Action execution visible.

### Phase 3

### T4: Transport reusable Engine with Agent
Depends on: T2
Where: src/server/lilka/agents/domain/services/ensure-portable-decision-engine.ts
Tests: Snapshot, Marketplace and Engine import tests.
Gate: No local Engine ID crosses package boundary.

### T5: Validate and commit
Depends on: T2, T3, T4
Where: .specs/features/reusable-system-one-engine/validation.md
Tests: Typecheck, focused unit suites, browser E2E, independent verifier.
Gate: Evidence reconciled and commit contains only owned files.

## Task Breakdown

T1 → T2 and T3 → T4 → T5. Tasks in the same phase do not depend on one another.

## Test Coverage Matrix

| Layer | Requirements | Check |
|---|---|---|
| Unit | ENG-01, ENG-02, HOOK-01, PORT-01 | focused Bun tests |
| Browser | ENG-01, ENG-02, HOOK-01 | Playwright chat and Hooks E2E |
| Runtime | ENG-02 | API mutation smoke with readback and negative cases |

## Gate Check Commands

`bun run typecheck`; `bun test` on focused suites; `bunx playwright test --config src/infrastructure/repo/playwright.config.ts` on changed E2E suites.
