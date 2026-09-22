# Composed Context Window Validation

**Date**: 2026-09-22
**Contract**: inline user-visible context-window correction
**Diff range**: `b2867ea85^..b2867ea85`
**Verifier**: independent sub-agent (author != verifier)

## Verdict

**PASS** - the chat no longer presents a global cap as a model context window, resolves the smallest declared generative window directly reachable from the selected agent or its authorized advisors when runtime usage is absent, and hides the control when no generative window applies.

## Spec-Anchored Outcomes

| Criterion | Spec-defined outcome | Evidence | Result |
| --- | --- | --- | --- |
| Runtime usage absent; a decision-first agent has an authorized advisor whose model declares `32_768` | Resolve `32_768` as the displayed fallback window | `test/unit/client/lilka/features/chat/context-window-presentation.test.ts:7` - `expect(resolveChatContextWindow(system1First, [system1First, system2])).toBe(32_768)` | PASS |
| More than one reachable generative model declares a window | Use the smallest declared window | `test/unit/client/lilka/features/chat/context-window-presentation.test.ts:17` - direct `64_000` plus advisor `32_768` asserts `32_768` | PASS |
| A purely decisional agent has no applicable generative model | Return no fallback window and hide the control | `test/unit/client/lilka/features/chat/context-window-presentation.test.ts:27` - resolver asserts `null`; `src/client/lilka/features/chat/components/ContextWindowControl/ContextWindowControl.tsx:66` returns `null` UI without an effective and declared window | PASS |
| A global `contextWindowCapTokens` exists without a declared model window | The cap must not create or display a context window | `test/unit/client/lilka/features/chat/context-window-control-focus.dom.test.tsx:121` - with cap `262_111`, asserts no context-window button | PASS |
| A declared model window is smaller than the global cap | Display the declared model window and use the cap only as a ceiling | `test/unit/client/lilka/features/chat/context-window-control-focus.dom.test.tsx:134` - asserts `0 / 33k`, `Compact at 23k`, and absence of `262k` | PASS |
| Chat renders the selected composition | Supply the resolved composed fallback to the control | `src/client/lilka/features/chat/ChatPage.tsx:1844` - `fallbackContextWindow: resolveChatContextWindow(selectedAssistant, agents)` | PASS |

**Status**: 6/6 outcomes match the contract.

## Gate Evidence

| Gate | Result |
| --- | --- |
| Focused Bun tests | PASS - 7 passed, 0 failed, 15 assertions across 2 files |
| TypeScript | PASS - `bun run test:bounded -- bunx tsc --noEmit --pretty false` |
| Production build | PASS - Lilka client, website client, and runner bundle built successfully |

The gate was scoped to this small client-side correction. The production build emitted only the repository's existing bundle-size advisory.

## Discrimination Sensor

The mutations ran in detached temporary worktree `/tmp/lilka-context-window-verifier.7dpDxI` at commit `b2867ea85`; the worktree was removed afterward.

| Mutation | Location | Expected detection | Result |
| --- | --- | --- | --- |
| Replace `Math.min(...declared)` with `Math.max(...declared)` | `src/client/lilka/features/chat/contextWindowPresentation.ts:16` | Composition test must reject `64_000` instead of `32_768` | KILLED - focused resolver suite failed exactly at the `32_768` assertion |
| Restore the previous cap-created window behavior (`effectiveWindow` falls back to the cap and `totalWindow` falls back to `effectiveWindow`) | `src/client/lilka/features/chat/components/ContextWindowControl/ContextWindowControl.tsx:43` | DOM test must reject a visible `262k` control without a declared model | KILLED - DOM suite failed because the forbidden button rendered with title `Context 0 / 262k` |

**Sensor depth**: lightweight, 2 behavior-level mutations
**Result**: 2/2 killed - PASS

## Code Quality

| Check | Result |
| --- | --- |
| No behavior beyond the requested presentation correction | PASS |
| Small single-purpose resolver; no speculative flexibility | PASS |
| Global cap remains only a ceiling over a declared window | PASS |
| Tests assert exact user-visible values and hidden state | PASS |
| Existing repository patterns and TypeScript checks preserved | PASS |

## Isolation

Before verification, the real checkout contained unrelated user-owned changes in `src/client/lilka/trpc/server.ts`, `src/server/lilka/hooks/application/runtime/`, and `test/integration/server/lilka/hooks/hook-runtime.integration.test.ts`. The build gate regenerated `test/test-manifest.json`; the verifier restored that generated file. After cleanup, `git status --porcelain` matches the original baseline exactly, excluding this validation report.
