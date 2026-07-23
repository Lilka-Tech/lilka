# Former launch metadata

- Name: lilka-memory-improvement-workflow
- Routing note: Use for Lilka work involving Memory Manager, Improvement Manager, automatic improvement proposals, scoped post-chat memory extraction, persisted agent prompts, ACP external-agent boundaries, or prompts/tools/memory ownership in `/Users/caleul/Documents/Work/Projects/lilka`.

# Lilka Memory / Improvement Workflow

## Source Of Truth

- Start in the live checkout at `/Users/caleul/Documents/Work/Projects/lilka`.
- Run `git status --short --branch` before edits.
- Inspect current source and runtime state before relying on older notes.
- For runtime prompt behavior, check both source prompt/seed files and `~/.lilka/lilka.db`; persisted `agent_entity.systemPrompt` can override source changes.

## Memory Extraction

- Treat post-chat memory extraction as scope-aware.
- `user` memory is always eligible; add `project`, `agency`, and `agent` scopes from the persisted conversation context when present.
- Rebuild memory context from stored conversation rows before prompt injection; do not rely only on ephemeral request payloads.
- Keep the Memories UI read-only unless the user explicitly asks for editing behavior.

## Improvement Manager

- Keep Improvement Manager ownership separate from Memory Manager ownership.
- Improvement Manager should propose or apply prompt, skill, and operational improvements; it should not rewrite user/project/agent memories as a shortcut.
- When the user asks whether a prompt is mature enough, prefer detailed decision rules with examples, target fields, validation expectations, and where edits land.
- If source prompt changes do not affect runtime behavior, inspect the SQLite prompt and migration/update path before widening the search.

## ACP Agents

- ACP is an execution backend/provider, not an agent "owner": prompt, tools, skills, and memory are always the Lilka agent's own, exactly like internal agents.
- Lilka injects memory context into the ACP execution branch the same way it does for internal agents — do not gate memory-context construction on `isAcpAgent`/`AgentType.ACP`.
- The Lilka model selector (`ModelEntity`/`ProviderEntity`, `model`/`fallbackModelIds`) never applies to ACP agents — mutation use-cases (`create-agent.use-case.ts`/`update-agent.use-case.ts`) strip those fields for ACP but must NOT filter/restrict tools, skills, or `toolCallPermissions` for ACP agents.
- When the underlying ACP itself exposes a model/mode choice, it is a dynamic ACP-native option (discovered via the `initialize`/`session/new` handshake, e.g. `AcpStreamAdapter.discoverOptions`), stored separately (`AgentEntity.acpOptions`) from the Lilka model field, applied to the session via `session/set_config_option`/`session/set_mode`, and configured only on the agent edit screen (`ConfigTab.tsx`) — never surfaced in `AgentPicker`/`ChatComposer` at chat/use time.
- Normalize ACP agents in both mutation and execution seams, but only for the model exclusion above — not for tools/skills/memory.

## Validation

- Use focused `bunx biome check <touched files>` first.
- Regenerate tRPC when routers/DTOs change.
- Use targeted integration/runtime smokes where available, but separate unrelated harness failures from the touched behavior.
- For local database behavior, run a direct SQLite inspection or migration smoke when safe.

## Common Pitfalls

- Do not blend memory scopes and improvement proposals into one subsystem.
- Do not assume seed-file prompt edits changed an already-persisted agent.
- Do not blame ACP logic for unrelated integration harness missing-import failures.
- Do not use stale references to deleted bootstrap helpers without checking `main.ts`, `app.module.ts`, and the current database bootstrap path.
