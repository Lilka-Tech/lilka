# T5 — existing editors and browser evidence

The existing Workshop, Agent configuration/capabilities, Agency Rules and Improvements review carry the configuration. No separate Agent/Agency persistence or opaque JSON-only product editor was introduced.

The UI implementer ran 46 tests across seven files (244 assertions), full TypeScript and focused Biome on 20 files. Root subsequently added route expectedResult editing, reported token counts, and stale-source proposal review blocking. `bun run test:bounded -- bun test test/unit/client/lilka/features/workshop/composition-policy-editors.dom.test.tsx` now passes 6 tests/25 assertions (`/tmp/lilka-processing-review-ui.log`). This includes changing one route without altering its siblings, saving its writing instructions, retaining unrelated advisor fields, enforcing numeric limits and disabling Apply while allowing Reject for a proposal requiring reconciliation.

Firefox with Playwright CLI exercised the real frontend/backend on port5188 using temporary SQLite and project `a507e12a-ae8c-474e-adb3-1c7a042b883a`. It installed four seeds with explicit Jev/Qwen references, changed the primary of System1only to Qwen and reloaded, then added System2only as an auxiliary and reloaded again. Both changes persisted without changing preset identity. It installed the conversation Agency with processing off and durable routes set to review. Removing its decision participant and running a selected controlled conversation produced a persisted clear failure,1ms and zero engine/delegation calls.

Artifacts:
- `output/playwright/composition/persisted-smoke-evidence.json`
- `output/playwright/composition/edited-agent.png`
- `output/playwright/composition/only-seed-with-auxiliary.png`
- `output/playwright/composition/agency-readiness.png`
- `output/playwright/composition/agency-manual-blocker.png`

Readiness now identifies the configured participant, missing primary engine or provider credential through the engine catalog, with a configuration link. The UI explicitly states that the existing decision-only execution boundary suppresses automatic triggers; manual testing remains available. Structured operational results render without another model call. Advisor activity retains input, shared context, recipient and control in live/history paths, including the nested runtime event bridge verified separately by root.

Browser and isolated backend were stopped; the existing LM Studio instance was left as found. Concurrent HMR once interrupted the in-progress dialog; reload resolved it. The old Skills filter labelled “Invalid” was clarified to “Show invalid skills”. Automated browser smoke is not a claim of human UAT or of actual Jev interpretation.
