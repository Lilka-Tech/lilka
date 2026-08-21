# Codex-style project memory extraction for Lilka

Status: implemented end to end for the seeded policy, project-scoped extraction, automatic scheduling, reconciliation, transparent status, idempotent writes, and model/ACP injection

## Goal

Adopt the Codex memory-curation behavior in Lilka's **Memory Manager system agent** so it can inspect conversations and generate or refresh the **principal project memory**.

This proposal does not redesign:

- the end user's own memory or preferences;
- the system prompt chosen by the user for ordinary agents;
- general agent personality or behavior;
- skills or Improvement Manager responsibilities.

The ordinary agent keeps its user-authored system prompt. The principal project memory is a separate contextual block appended by Lilka when that agent executes inside the project.

## Intended flow

```text
project conversation ends
        |
        v
background coordinator records `running` and invokes Memory Manager
        |
        v
Memory Manager reads persisted conversation history
        |
        v
Codex-style curation policy decides what is durable
        |
        v
principal project memory is created or regenerated
        |
        v
coordinator records the outcome, policy and profile provenance
        |
        v
next project execution receives:
user-authored agent system prompt + principal project memory
```

The first implementation target is the project-level principal memory. Granular memory search and other scopes can remain as existing capabilities, but are not the goal of this change.

## Implemented behavior

### Extraction agent seed

The system agent is seeded by:

- `memory-manager-agent.seed.ts`;
- `memory-manager-agent.prompt.ts`.

The seed version-migrates the system-owned Memory Manager policy. Runtime state can be inspected in `~/.lilka/lilka.db`, because the persisted `agent_entity.systemPrompt` is what the extraction call uses.

### Extraction execution

`MemoryExtractionEvaluatorService` rebuilds the conversation history from persisted rows and sends two instruction layers to the model:

1. the Memory Manager's persisted `systemPrompt`;
2. an additional extraction prompt assembled inside `formatExtractionPrompt()`.

The durable curation policy lives in the versioned Memory Manager prompt. The conversation-specific prompt carries only runtime evidence and the tool/output contract.

`MemoryManagerConfigAdapter` selects the system `Memory Manager` explicitly and uses only its configured model fallbacks. It fails visibly instead of borrowing another agent when that configuration is absent or ambiguous.

### Project-memory injection

For direct project conversations:

- `GenerateConversationStreamUseCase` passes `projectId` to `MemoryContextContract`;
- `MemoryContextService` loads the matching `MemoryProfileEntity`;
- `AiAdapter` appends it to the built system prompt;
- `AcpStreamAdapter` appends the same memory context to the ACP preamble.

Therefore principal project memory is injected in direct model and ACP chats when:

- the conversation/input contains the correct project ID;
- the scope is enabled;
- an active, non-empty project profile exists.

Agency task steps pass `input.projectId` to `memoryContext.buildContext()`, so direct and agency execution share the same project-memory boundary for model and ACP backends.

### Scheduling, reconciliation, and visibility

- completed project conversations schedule extraction asynchronously after response/title persistence;
- completed linked tasks schedule the same conversation-level extraction;
- in-flight work is deduplicated and an already processed conversation revision is not processed twice;
- the daily system agency remains a reconciliation path, not the primary trigger;
- the project Memory UI polls extraction state, shows pending/running/completed/skipped/failed outcomes, policy version, latest error, and reconciliation state;
- `Reprocessar pendentes` schedules stale and failed project conversations without requiring a full task or chat runtime;
- failures never block the original chat response and never mark the source revision as successfully processed.

Each conversation persists `memoryExtractionStatus`, attempt/source timestamps, error, compact change summary, policy version, and generated profile ID/version. Status writes intentionally do not mutate the conversation's source `updatedAt`, preserving idempotency.

## Canonical Memory Manager system prompt

Create one versioned prompt constant used as the authoritative policy for the seeded Memory Manager. It should adapt the Codex memory-generation policy to Lilka's entities and tools.

The prompt should tell the extractor to:

1. Use persisted conversation history as evidence.
2. Skip clearly self-contained, transient, speculative, or low-value details.
3. Capture durable project decisions, conventions, paths, commands, architecture, failure patterns, validation rules, and explicit corrections.
4. Prefer current authoritative evidence over older assumptions.
5. Distinguish confirmed facts, user instructions, inference, rejected alternatives, and unresolved questions.
6. Preserve exact identifiers and technical handles when they help future project work.
7. Resolve conflicts using explicitness, recency, current source evidence, and contextual applicability.
8. Never store secrets, credentials, tokens, private keys, session data, or sensitive payloads.
9. Produce a compact operational memory for future agents, not a chronological conversation summary.
10. Update only project memory records/profiles; never rewrite an ordinary agent's system prompt, user memory, skills, agencies, or Improvement Manager artifacts.

For the principal project memory, the output should be an answer-first operational guide containing only durable, high-impact information. Evidence-heavy and one-off details should remain granular if the existing granular store is retained.

The prompt must include an explicit output contract for the selected execution mode:

- tool-driven extraction: inspect existing project memory, then call the allowed create/update/profile tools;
- text consolidation: return only the complete replacement profile or `<NO_CHANGE>`.

## Prompt ownership

Avoid maintaining competing copies of the curation rules.

Recommended structure:

- `PROJECT_MEMORY_CURATION_POLICY`: shared, versioned rules;
- `MEMORY_MANAGER_SYSTEM_PROMPT`: role, ownership, tools, and the shared policy;
- extraction user prompt: conversation identity, project identity, evidence/history, and a reference/reminder to follow the system policy;
- consolidation user prompt: current principal project memory, candidate records, token budget, and output contract.

The conversation-specific user prompt must not redefine the complete curation policy.

## Implementation phases

### Phase 1: make the current contract reliable

- Make `MemoryManagerConfigAdapter` select the `Memory Manager` system agent explicitly by stable identity/name.
- Fail clearly when that agent or its model is not configured; do not silently borrow an unrelated agent prompt.
- During bootstrap, assign a model only when exactly one unambiguous configured model exists; otherwise require explicit configuration.
- Pass `input.projectId` into memory-context construction for agency task steps.
- Add tests proving principal project memory injection in direct model, direct ACP, agency model, and agency ACP execution.
- Add diagnostic trace fields for project ID, project profile ID/version, and whether memory was injected.

### Phase 2: install the Codex-style extraction policy

- Extract the canonical project-memory curation policy into one versioned prompt module.
- Replace the current Memory Manager seed prompt with the adapted policy.
- Reduce `formatExtractionPrompt()` to runtime evidence and output instructions.
- Update seed migration markers/version so existing Lilka-owned persisted prompts migrate safely.
- Preserve a genuinely user-customized Memory Manager prompt unless product behavior explicitly makes this system-owned and non-editable.

### Phase 3: project-profile generation

- Restrict the first extraction increment to conversations with a persisted `projectId`.
- Query the existing project profile and relevant granular project memories before writing.
- Make extraction idempotent by conversation/update revision so retries do not create duplicates.
- Regenerate the principal project memory only when durable project knowledge changed.
- Persist the source conversation IDs, extraction timestamp, policy version, and generated profile version for auditability.

### Phase 4: runtime feedback loop

- Trigger project-memory extraction after a completed project conversation, asynchronously.
- Keep the daily Memory Extraction agency as reconciliation/backfill rather than the only extraction mechanism.
- After extraction, verify that the next execution in the same project receives the new profile version.
- Surface extraction failures without blocking the original conversation response.

## Principal project memory format

Recommended generated shape:

```markdown
# Project memory

## Architecture and business behavior
- Durable decisions and important system behavior.

## Working conventions
- Project-specific implementation, validation, and tooling conventions.

## Important technical handles
- Repositories, paths, classes, commands, environments, issue IDs, and recurring errors.

## Current decisions and boundaries
- Confirmed decisions and explicit constraints that remain active.

## Known pitfalls
- Repeated failure patterns and the evidence-backed way to avoid them.
```

Do not include a user profile, ordinary agent system instructions, chat narration, secrets, or transient task status.

## Validation

- Unit-test Memory Manager selection and the no-fallback-to-unrelated-agent rule.
- Unit-test the curation policy against transient chatter, explicit project decisions, secrets, conflicting evidence, and `<NO_CHANGE>` cases.
- Integration-test source seed migration against a temporary SQLite database.
- Integration-test profile creation/update with persisted conversation rows.
- Prove the generated project profile is injected on the next direct model and ACP chat.
- Prove the same profile is injected in model-backed and ACP-backed agency task steps.
- Prove a conversation from project A cannot update or inject project B's profile.
- Report injected profile ID/version and extraction policy version in execution diagnostics.

## Acceptance criteria

1. The seeded Memory Manager uses the versioned Codex-style project-memory curation policy.
2. Extraction always uses that Memory Manager's own prompt/model or fails explicitly.
3. A completed project conversation can create or update exactly that project's principal memory.
4. The next execution receives the principal project memory separately from the user-authored agent system prompt.
5. Injection is proven for direct and agency execution, with model and ACP backends.
6. User memory, ordinary agent system prompts, skills, and Improvement Manager artifacts are untouched.

## Remaining product tuning (not functional gaps)

- What maximum token/character budget should the principal project memory have?
- Should granular project memories remain visible/queryable long term, or become internal evidence behind the principal profile?
- Should operators be able to inspect the per-conversation change summary in a dedicated history view, beyond the current aggregate status card and persisted API fields?
