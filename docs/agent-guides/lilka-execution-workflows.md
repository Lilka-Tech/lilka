# Lilka execution and project ownership

## Project boundary

The configured project folder is the hard boundary for Code, Files, Harness resources, custom tools, task execution and ACP. Never infer sibling folders as part of a project. ACP is an execution backend for a Lilka-owned agent; the agent's prompt, permissions, skills, memories and tools remain authoritative.

## Custom tools

Custom tools and tool packs are always project-owned. A saved or installed tool is not automatically granted to an agent. Agent permissions reference stable tool `ref` values and become executable only when the corresponding local revision is resolved, compatible, reviewed and `ready`.

Resolution order is built-ins followed by custom tools belonging to the active project. Every execution validates the input schema, project ownership, status, local approval, required secrets or MCP binding, executor policy and output schema. This applies to direct calls, progressive discovery, subagents, agencies, triggers and ACP-backed agents.

Supported executors are HTTP, MCP wrappers, composition DAGs, and TypeScript or Python scripts. HTTP execution blocks undeclared hosts, private or metadata addresses unless explicitly allowed, credentials embedded in definitions, and unsafe redirects. Composition nodes resolve tools by `ref`, never display name. Scripts exchange one JSON value through stdin/stdout and receive only a minimal environment plus declared secrets.

When the host cannot enforce every declared filesystem, network and subprocess capability, execution is permitted but must be reported as `enforcement: degraded`. Timeout, cancellation, output limits, minimal environment and secret redaction still apply. The UI and trace must never describe degraded execution as sandboxed.

## Harness

Each project has exactly one harness location, resolved by `HarnessLocationResolver`:

- Embedded (`project` mode): `<localFolderPath>/.lilka`, versioned inside the project repository (or as an independent control repository inside `.lilka` for composite multi-repo workspaces).
- Dedicated (`dedicated` mode): a separate external Git repository referenced by `project.harnessRepositoryPath`. The repository itself is the harness root (`manifest.yaml`, `resources/`, `events/` live at its top level). This lets a multi-Git workspace share one harness independent of any single repository.

The relationship is strictly 1:1: a project has at most one harness location, and a dedicated repository is used by at most one project. `HarnessRepositoryPolicyService` normalizes the path (`realpath`), rejects a repository already linked to another project, and rejects linking a dedicated repository while the project still has an embedded `.lilka` manifest.

Project snapshots use schema version 7. Custom tools are projected to:

- `resources/tools/<id>/tool.yaml` (relative to the harness root);
- `resources/tools/<id>/src/**` for readable TypeScript or Python sources;
- `resources/tool-packs/<id>.yaml`.

Locally authored tools embed their portable definition and source. Marketplace tools and paid tools share only immutable reference, version, digest, public metadata and declared capabilities. Secrets, entitlement payloads, bindings, approvals, caches and paid package bodies remain local in SQLite or the harness root's `.runtime` and must never enter Git.

Executable Harness changes are always `review-required`. Reconciliation rejects symlinks, path escapes, undeclared or missing source files, divergent source, duplicate refs, runtime-name conflicts and immutable digest changes. Imported agent permission refs remain inactive while a tool is unresolved, incompatible, suspended, entitlement-required or awaiting review.

## Change provenance and validation

Tool revisions are immutable by `ref + version + digest`. Editing produces a new revision; an increased capability set requires a new local approval. Manual update is the only update path. Deletion must fail while an agent, composition or pack depends on the tool unless the caller explicitly removes those references.

Use the Workshop test identity to exercise the same runtime policy as chat while keeping a separate trace. Before publishing or sharing, verify that no secret value appears in manifests, source, snapshots, logs, errors or traces. Run long suites through `bun run test:bounded -- <command>` and check for orphaned Bun, Electron, Vite and Lilka server processes after runtime or E2E validation.
