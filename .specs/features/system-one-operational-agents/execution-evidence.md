# System 1 Operational Agents — Author Execution Evidence

Date: 2026-09-21
Scope: T21–T25 author evidence. This is not the independent verdict and does not replace `validation.md`.

## Behavior evidence prepared for the verifier

| Requirements | Behavior-level assertion evidence |
| --- | --- |
| S1OA-01–06 | `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:1`, `test/unit/server/lilka/modules/cognitive-runtime/typed-decision-question.service.test.ts:1` |
| S1OA-07–15 | `test/unit/server/lilka/modules/cognitive-runtime/capability-proposal-builder.service.test.ts:1`, `test/unit/server/lilka/modules/cognitive-runtime/closed-argument-resolver.service.test.ts:1`, `test/unit/server/lilka/modules/cognitive-runtime/capability-effect-guard.service.test.ts:1`, `test/unit/server/lilka/modules/cognitive-runtime/closed-agent-executor.service.test.ts:1`, `test/e2e/lilka/cognitive-runtime/cognitive-closed-orchestration.e2e.test.ts:1` |
| S1OA-16–21 | `test/unit/server/lilka/modules/cognitive-runtime/composition-authority.test.ts:1`, `test/unit/server/shared/cognitive/project-runtime-context-policy.test.ts:1`, `test/unit/client/lilka/features/projects/agent-runtime-editor.dom.test.tsx:1`, `test/integration/server/lilka/cognitive-runtime/composition-seeds.integration.test.ts:1` |
| S1OA-22–25 | `test/unit/server/lilka/modules/cognitive-runtime/operational-result.test.ts:1`, `test/unit/client/lilka/components/agent-msg/operational-result.dom.test.tsx:1`, `test/unit/client/lilka/features/projects/agent-runtime-editor.dom.test.tsx:1` |
| S1OA-26–31 | `test/unit/server/lilka/modules/cognitive-runtime/system-one-operational-harness.test.ts:1`, `test/e2e/lilka/cognitive-runtime/system-one-operational.e2e.test.ts:1`, `test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts:1` |

The independent verifier must re-derive these mappings, check the asserted values against the specification and run the discrimination sensor for type, authority, precedence and generative isolation. File-start citations identify the test artifacts without claiming that every line is evidence.

## Exact gates

- `bun run test:manifest`: PASS; regenerated `1,345` files across `1,244` batches.
- `bun run check`: FAIL at repository lint after runtime-policy and typecheck passed; Biome reported `47` errors, `488` warnings and `62` infos across `4,247` files. Reported examples are in unrelated pre-existing dirty-tree files; no rule or threshold was weakened.
- `bun run build`: PASS for the Lilka client, website and Bun runner bundle; only chunk-size warnings.
- `bun run test`: FAIL, `1,234/1,244` batches passed. The ten failed batches were `strategies.e2e`, client i18n, five cognitive/shared SQLite isolation batches, marketplace tenancy, provider enum and shared ports. These are retained as repository-level residuals rather than promoted to PASS.
- `bun run test:e2e:strategies`: PASS, `4/4` Firefox tests. The isolated gate distinguishes the feature behavior from the shared full-run failure.
- `bun test test/unit/server/lilka/modules/cognitive-runtime/system-one-operational-harness.test.ts test/e2e/lilka/cognitive-runtime/system-one-operational.e2e.test.ts`: PASS, `3/3`, 29 assertions.
- `LILKA_COGNITIVE_LAYA=1 LILKA_AUTHORIZED_MCP_EVIDENCE=<sanitized-authorized-evidence> bun test test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts`: PASS, `1/1`, 16 assertions. Laya ran on loopback port `1235`; authorized read-only Jira evidence came through Access Broker and contained only sanitized issue keys.
- `bun x tsc --noEmit`: PASS.

## External and verification boundary

The real-provider gate is opt-in and is PASS only for this run with a reachable local Laya and fresh authorized read-only MCP evidence. Missing authorization fails explicitly with `REAL_MCP_AUTH_BLOCKED`; fixture evidence is not accepted. No Jira writes, comments or messages were performed. The author did not create `validation.md`, did not run the independent discrimination sensor and does not claim the TLC completion verdict; those belong to the fresh verifier after this commit.
