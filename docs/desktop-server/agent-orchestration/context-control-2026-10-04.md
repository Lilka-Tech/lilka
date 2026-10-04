# Context control and chat history — 2026-10-04

User request: preserve visible chat history, restore usage/manual compression controls, expose the configured context limit as a Hook, and use an inspectable agent prompt for default compression.

Initial evidence:
- Existing Kiro conversation `48564102-f604-4701-83ff-a07d309b2588` retains 15 messages in SQLite. A headless Firefox reload renders them after queries complete; the initial empty state is misleading.
- `ContextWindowControl` returned no UI when an ACP provider did not report its context window.
- Manual compression did not pass the conversation agent scope into the Hook lifecycle.
- Compression agent actions produce `compression-result`, while pre-generation preparation only decoded `compression-selected` and did not supply the source conversation to the Hook agent.

Implemented:
- Explicitly opened archived conversations stay selected and display their historical messages. Query failures preserve selection and render an error; pending history has a loading indicator.
- Context control remains visible for ACP with unknown capacity. It displays unknown usage honestly, an editable token cap, the 70% trigger, manual compression, and a link to the exact `context_limit_reached` Hook.
- A visible default `Context Compressor` agent and prompt use the conversation engine through an explicit Hook setting. Agent summaries become immutable checkpoints directly, without a second generation. Manual and automatic compression have separate Hooks.
- `context_limit_reached` carries observed/estimated usage and source context. Disabling it prevents automatic compression; ACP reports pressure if compression is unavailable. History budgeting uses the same conservative character/token ratio as the model mapper and includes instructions.
- New projects receive inspectable Hook defaults when created. Existing edits and disabled settings are preserved. A malformed default failure policy from an interrupted development reload is repaired narrowly and idempotently.
- Global agents explicitly referenced by project Hooks are portable in the project snapshot; imports create project-owned copies.

Validation:
- Headless Firefox on the real Lilka project confirmed the existing 15-message chat and the visible context-limit Hook, compressor, conversation-engine option, and full prompt. Artifacts: `output/playwright/context-limit-control.png`, `output/playwright/context-limit-hook-live.png`.
- New E2E creates a real project/conversation, edits the default prompt, sends messages, compresses manually, changes the cap through UI, executes automatic compression, reloads persisted history, and opens/reloads the archived conversation. Only model tokens are controlled; Nest lifecycle, Hook execution, checkpoint persistence, and UI are real.
- Agency workshop regressions were updated to select the created Hook instead of assuming it is the last existing default. Both workshop tests passed after defaults became visible at project creation.
- An isolated checkout containing only staged changes passed typecheck, scoped Biome checks, 133 backend tests (one platform-dependent skip), 60 client tests, and the global-compressor snapshot roundtrip.
- The isolated full agency E2E run passed 27 scenarios and failed the existing timing-sensitive cancellation scenario. Rerunning the cancellation file passed both cases without changes. All 28 distinct scenarios passed across these runs; the initial full run was not clean.
- The expanded snapshot suite still fails its existing agency-description projection test. The same failure was reproduced with the HEAD implementation, establishing that it predates this change. The compressor snapshot regression passes.
- New compression E2E controls model output; it does not establish successful compression against an external ACP provider. The real project UI and persisted history were checked separately.
- No merge or deployment is part of this change.

Follow-up — simplified context popover:
- Removed the heading, explanatory paragraphs, numeric cap field, and Hook links from the popover. Usage and the selected compression point share one line; a slider adjusts the trigger, including when provider capacity is unknown.
- Manual compression remains a simple button. The focus button appears on hover or keyboard focus, and is available directly on touch devices. Its optional textarea retains the existing focus-instruction payload.
- Validated with five DOM regressions, typecheck, scoped Biome checks, and the updated Firefox headless E2E (manual compression, hidden/hover focus, slider persistence, automatic compression, and history reload).

Follow-up — button, usage, and activity labels:
- Compression is a full-width bordered button with a Pencil icon appearing on hover or keyboard focus. Clicking the icon opens the optional focus textarea without invoking compression.
- ACP responses without usage metrics previously left the context display empty. Provider measurements take priority; otherwise the UI estimates retained history, tool results, live text, and checkpoint summary, marking the count with `≈`. Unknown provider capacity stays unknown. Hidden provider/system instructions cannot be measured by this estimate.
- Successful tool-call captions omit the redundant Completed label; tool failures retain their indication.
- Activity phrases are code presets in `StreamingIndicator/streaming-status-phrases.ts`, translated in i18n files. `useActivityPhrase` rotates them every 12 seconds and `globals.css` animates the shimmer. `AgentMsg` may read `providerMetadata.activitySummary`, but no backend producer or active UI editor currently exists. An LLM-generated activity label requires connecting a producer and persisted metadata; ongoing status also needs a phase-aware source.
- Validation: 21 focused client tests passed, typecheck passed, and Firefox headless E2E passed after verifying full button width, hidden/hover Pencil icon, focus textarea, slider save, automatic agent compression, and history reload.
- The real retained ACP conversation now renders `≈ 2k / —` in its context popover and zero Completed tool captions. The isolated staged checkout also passed typecheck and the same 21 client tests; scoped Biome errors were resolved.
