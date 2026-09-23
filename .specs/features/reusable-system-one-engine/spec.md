# Reusable System 1 Engine and compact Hook configuration

## Problem Statement

The Agent Runtime editor hid most models and ACP, while a large Agent-owned decision graph obscured the execution choice. Hook drafts expanded across User, Project and Agent screens. A graph travelled with an Agent, but its reusable Engine configuration did not.

## Out of Scope

Changing provider capabilities by model name, replacing Hook lifecycle semantics, changing Tool authorization, or publishing a standalone Engine listing without an Agent.

## Assumptions & Open Questions

| Assumption | Chosen default | Rationale |
|---|---|---|
| Engine ownership | Workshop project catalog plus a global default | One Engine can serve multiple Agents. |
| Runtime graph | Snapshot on Agent | Runs remain stable and portable. |
| Marketplace format | Engine metadata embedded with Agent package | Existing Agent package already transports the graph. |

Open questions: none.

## User Stories

As an Agent author, I can select a model or ACP and, for a typed choice model, choose a reusable Engine. As a Hook author, I can find each lifecycle event and test a rule without opening every empty draft. As a recipient, I can edit an imported Engine in the Workshop.

## Acceptance Criteria

1. When an Agent execution page opens, the system shall show all catalog models and ACP as alternative execution backends.
2. When the selected model exposes typed `choice`, the system shall show the Workshop Engine selector; for other models or ACP, it shall hide it.
3. When a new typed Agent is saved without a chosen Engine, the system shall attach the default Engine and its executable graph.
4. When a Workshop Engine is updated, the system shall version its graph and propagate it to linked Agents; it shall reject stale edits, cross-project association and deletion while linked.
5. When a Hook page opens, the system shall list lifecycle boundaries and phases compactly, explain resolution and let the user simulate a draft on demand.
6. When an Agent with a reusable Engine is exported for sharing or Marketplace, the system shall include portable Engine metadata and graph; on import it shall reconstruct a project Engine without local IDs.

## Requirement Traceability

| Requirement ID | Acceptance criterion | Evidence |
|---|---|---|
| ENG-01 | 1, 2 | AgentRuntimeSection and UI tests |
| ENG-02 | 3, 4 | Engine router, Agent use cases and E2E |
| HOOK-01 | 5 | Hook editor and E2E |
| PORT-01 | 6 | Snapshot, Marketplace and portability tests |
