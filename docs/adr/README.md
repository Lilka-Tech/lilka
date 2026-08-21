# Architecture Decision Records

This directory records architectural decisions for Lilka that must remain
understandable independently from the implementation and from any single agent
conversation.

## Index

| ADR | Title | Status | Date |
| --- | --- | --- | --- |
| [0001](0001-durable-execution-traces-and-debug-surface.md) | Durable execution traces and a contextual debug surface | Proposed | 2026-07-29 |
| [0002](0002-append-only-context-checkpoints.md) | Append-only context checkpoints and lossless compaction | Proposed | 2026-07-29 |
| [0003](0003-workspace-lineage-and-asynchronous-promotion.md) | Workspace lineage and asynchronous revision promotion | Accepted | 2026-07-29; amended 2026-08-20 |
| [0004](0004-autonomous-task-collaboration-protocol.md) | Autonomous task collaboration and explicit terminal semantics | Proposed | 2026-07-29 |

## Status lifecycle

`Proposed -> Accepted -> Deprecated/Superseded`

A proposal may also become `Rejected`. Once an ADR is accepted, architectural
changes should be recorded in a new ADR that supersedes it instead of rewriting
the original decision.

## Review expectations

An ADR is ready to become accepted when:

- its context and decision boundaries match the live implementation;
- viable alternatives and their trade-offs are represented honestly;
- security, storage, migration, cleanup, and failure behavior are explicit;
- implementation and acceptance criteria are testable;
- related ADRs and ordering constraints are linked.
