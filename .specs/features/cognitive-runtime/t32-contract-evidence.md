# T32 journal consumer contract: PASS

Production delta: await the two JournalPartBuffer.append calls in GenerateConversationStreamUseCase (stream forwarding and citation warning). No changes to JournalPartBuffer, no queue/backpressure changes, no baseline changes, and no commit/index operations. The user's synchronous buffer still resolves the await immediately; the committed asynchronous contract is now respected.

The new E2E boots the production Nest/SQLite path, gives the policy an available model fallback, injects a rejected append promise at each boundary, and checks the original rejection plus durable message, trace and model-call failure state. The failure is after a published tool-call in the streaming case; the citation-warning case is after generation. The test suppresses the intentionally ignored promise's global rejection handler so the pre-fix failure comes from the missing outcome, rather than an unhandled-rejection trap.

- RED on real checkout: /tmp/lilka-cognitive-t32-journal-red.log, 0 pass / 2 fail.
- RED on clean committed-contract checkout: /tmp/lilka-cognitive-t32-clean-journal-red.log, 0 pass / 2 fail. Both received undefined failure instead of the append error.
- GREEN real checkout with user buffer unchanged: /tmp/lilka-cognitive-t32-journal-green.log, 2 pass / 18 assertions.
- GREEN clean checkout (/tmp/lilka-cognitive-contract-fix): /tmp/lilka-cognitive-t32-clean-journal-green.log, 35 pass / 153 assertions / 5 files. Covers new E2E, existing persisted policies/events, conversation usecase and committed buffer unit tests.
- Focused Biome: PASS on both owned files.

| T32 criterion | Assertion evidence | Outcome |
| --- | --- | --- |
| append rejection propagates | cognitive-journal-propagation.integration.test.ts:42 expect(result.failure).toBe(failure) | Same failure returned |
| durable failed lifecycle | :43 lifecycleStatus failed, :44 completedAt null, :45 trace failed, :47 single model-call failed | SQLite state records interruption |
| no fallback or duplicate effect | :48 provider-fallback false, :49 fallback model unused, :51 toolEffects 1 | Existing action not replayed |
| partial execution preserved | :50 assistant streamParts contains tool-call | Failed message retains execution evidence |

The generated tRPC contract was separately regenerated from committed router/DTO sources in an isolated worktree. Its only delta removes the unavailable CompactConversationContextInputSchema import and restores ConversationGenerationConversationIdSchema as the committed router declares. The real working generated file and pre-existing focus edits are preserved by staging the clean generated blob directly.

Clean committed-source gates all exit 0: `/tmp/lilka-cognitive-t32-clean-generate-check-final.log` (generation), `/tmp/lilka-cognitive-t32-clean-check-final.log` (full quality/typecheck), `/tmp/lilka-cognitive-t32-clean-build-final.log` (Client, website, runner). Standard manifest discovers 1,264 files / 1,170 batches including the integration regression.

All assertions apply independently to tool-result and citation-warning. Manifest: /tmp/lilka-t32-runtime-files.txt (two files). Both files copied to the clean contract checkout; root owns full check/build and the separate generated DTO reference fix.


Clean gate continuation:

- Moved the new production-harness test to test/integration/server/lilka/cognitive-runtime/cognitive-journal-propagation.integration.test.ts in both checkouts. Removed only the new former E2E file and changed its fixture import. The default scanner now includes it without scanner changes.
- bun run test:manifest: exit 0; 1264 files / 1170 batches, new case isolated in sqlite tier. /tmp/lilka-cognitive-t32-clean-manifest.log.
- New integration path rerun: 2 pass / 18 assertions; /tmp/lilka-cognitive-t32-clean-journal-moved-green.log.
- bun run generate:check: exit 0, /tmp/lilka-cognitive-t32-clean-generate-check.log. The command compares the entire trpc directory worktree against index. Only server.ts has the root-staged DTO correction; regeneration adds zero unstaged trpc changes (api.ts remains unchanged). No worker staging or commits.

- Final clean bun run check after the move and regeneration: exit 0, /tmp/lilka-cognitive-t32-clean-check-final.log. Typecheck, lint, Knip, dependency graph and quality ratchet pass; no baseline edits.
- Final clean bun run build after the move and regeneration: exit 0, /tmp/lilka-cognitive-t32-clean-build-final.log. Client, website and runner build successfully.
- Clean worktree left stable: root-staged server.ts, unstaged two-line usecase fix, generated test/test-manifest.json (1264/1170), and the new untracked integration test. No other clean files changed by this worker.
