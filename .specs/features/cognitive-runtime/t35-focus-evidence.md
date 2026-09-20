# T35 existing focus contract integration: PASS (focused gates)

Base checkout /tmp/lilka-cognitive-contract-fix remains at d05a69bfd25a3bcce1f4e00441d7269892ba89d5. Source copied only from /tmp/lilka-t35-focus-snapshot, never from current REAL. No files copied to REAL, staging, commits, baseline edits or scanner changes.

Snapshot manifest /tmp/lilka-t35-focus-files.txt now contains 13 files: eight original paths, the added manual-compaction-policy integration test, three localized help keys, and the existing focus DOM test with one additive help assertion. Every manifest file is byte-identical between clean and snapshot.

Tests:
- Focus DOM: 2 pass / 8 assertions, exit0. Existing failing focus flow preserved; help assertion added. /tmp/lilka-cognitive-t35-focus-dom-final.log.
- Five backend files (compaction service, prepare-context usecase, DTO, SQLite manual policy integration, MessageRouter integration): 22 pass / 78 assertions, exit0. /tmp/lilka-cognitive-t35-focus-backend-final.log.
- Manual policy test retains every original assertion and covers four cases: generative/closed explicit policy, each with focus undefined and 'Summarize with global model', plus existing legacy override case. Exact checkpoint data survives; zero configured/global model lookups for explicit policies. The focus is an instruction for model-generated summaries and does not alter deterministic checkpoints; UI now explains that distinction.

Gates:
- Focused Biome and git diff --check: exit0.
- bun run generate:ci: exit0; /tmp/lilka-cognitive-t35-generate.log.
- Repeated bun run generate:ci: exit0 and both tRPC files byte-identical; /tmp/lilka-cognitive-t35-generate-repeat.log. Diff against base contains only two server.ts replacements: import CompactConversationContextInputSchema and use it for compactConversationContextNow input. api.ts unchanged. generate:check was not used to conceal the expected unstaged candidate diff; index remains empty.
- Default bun run test:manifest: exit0,1265 files/1171 batches. Exactly one test added: test/unit/server/lilka/modules/messages/inbound/dtos/compact-conversation-context.dto.test.ts; none removed.
- Final bun run check: exit0; /tmp/lilka-cognitive-t35-clean-check-final.log. No new quality finding/baseline change.
- Final bun run build: exit0; /tmp/lilka-cognitive-t35-clean-build-final.log (Client, website, runner).

REG-043 recorded in clean .specs/features/cognitive-runtime/regressions.md. The previous immutable full suite failed only the focus DOM case (1169/1170 pass), retained at /tmp/lilka-cognitive-clean-full-suite-final.log. No test was deleted or weakened. A fresh immutable full suite after T35 commit remains pending.

Additional root-owned generated outputs: src/client/lilka/trpc/server.ts and test/test-manifest.json; new regression row in clean regressions.md. These are outside the13 source/test snapshot paths and have not been staged.

| Criterion | Located outcome assertion | Result |
| --- | --- | --- |
| UI optional focus | context-window-control-focus.dom.test.tsx:73–96 checks disclosure, typed focus mutation payload, and deterministic limitation text | PASS, original assertions retained |
| DTO trim/bound/optional | compact-conversation-context.dto.test.ts:10 `expect(result.data?.focusInstruction).toBeUndefined()`, :16 exact trimmed string, :21 `expect(result.success).toBe(false)` at501chars | PASS |
| Manual/automatic separation | prepare-conversation-context.use-case.test.ts:81–82 asserts supplied manual focus and undefined automatic focus | PASS |
| Explicit policy preserves authority and checkpoint | manual-compaction-policy.integration.test.ts:98–101 `expect(modelResolutions).toBe(0)`, `expect(globalModelLookups).toBe(0)`, retained COPPER-417 and fallbackUsed true, same assertions parameterized with/without focus | PASS |

Adequacy: unchanged existing failure repaired, assertions preserved/additive, source and test changes limited to the pre-existing focus contract and explicit-policy boundary.
