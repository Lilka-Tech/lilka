# Lilka execution and project ownership

## Project boundary

The configured project folder is the hard boundary for Code, Files, Harness resources, custom tools, task execution and ACP. Never infer sibling folders as part of a project. ACP is an execution backend for a Lilka-owned agent; the agent's prompt, permissions, skills, memories and tools remain authoritative.

## Custom tools

Custom tools and tool packs are always project-owned. A saved or installed tool is not automatically granted to an agent. Agent permissions reference stable tool `ref` values and become executable only when the corresponding local revision is resolved, compatible, reviewed and `ready`.

Resolution order is built-ins followed by custom tools belonging to the active project. Every execution validates the input schema, project ownership, status, local approval, required secrets or MCP binding, executor policy and output schema. This applies to direct calls, progressive discovery, subagents, agencies, triggers and ACP-backed agents.

Supported executors are HTTP, MCP wrappers, composition DAGs, and TypeScript or Python scripts. HTTP execution blocks undeclared hosts, private or metadata addresses unless explicitly allowed, credentials embedded in definitions, and unsafe redirects. Composition nodes resolve tools by `ref`, never display name. Scripts exchange one JSON value through stdin/stdout and receive only a minimal environment plus declared secrets.

When the host cannot enforce every declared filesystem, network and subprocess capability, execution is permitted but must be reported as `enforcement: degraded`. Timeout, cancellation, output limits, minimal environment and secret redaction still apply. The UI and trace must never describe degraded execution as sandboxed.

## Harness

Harness filesystem operations use an asynchronous Node-API module built from `src/infrastructure/native/harness-fs` with locked Rust dependencies. It walks each directory with no-follow semantics and keeps I/O relative to opened handles, so replacing an ancestor with a symlink cannot redirect a checked operation. Immutable entries use atomic create-only publication. The module is bundled into the desktop runtime; end users do not need Rust. Source development requires Rust/Cargo: `bun run build:harness-fs` prepares focused tests, and normal startup, full-suite and desktop-build scripts prepare it automatically. A missing binary produces an explicit error; there is no path-based fallback.

Harness Git status and initialization use the native module as well. Only the fixed status, repository-root and init commands are accepted. Unix processes inherit an opened directory through fchdir; Windows keeps every path component open without delete sharing for the operation. Git environment overrides are removed, filesystem monitor hooks are disabled, and status is limited to the intended worktree/pathspec. Calls have a 30-second timeout and 4 MiB output limits. A changed or unsafe directory returns an explicit error rather than following a replacement symlink. This does not wrap external memory engines or arbitrary project execution.

Each project has exactly one harness location, resolved by `HarnessLocationResolver`:

- Embedded (`project` mode): `<localFolderPath>/.lilka`, versioned inside the project repository (or as an independent control repository inside `.lilka` for composite multi-repo workspaces).
- Dedicated (`dedicated` mode): a separate external Git repository referenced by `project.harnessRepositoryPath`. The repository itself is the harness root (`manifest.yaml`, `resources/`, `events/` live at its top level). This lets a multi-Git workspace share one harness independent of any single repository.

The relationship is strictly 1:1: a project has at most one harness location, and a dedicated repository is used by at most one project. `HarnessRepositoryPolicyService` normalizes the path (`realpath`), rejects a repository already linked to another project, and rejects linking a dedicated repository while the project still has an embedded `.lilka` manifest.

Harness sharing is a separate, explicit opt-in (`project.harnessSharingEnabled`). Choosing a location never enables sharing by itself. Disabling sharing stops projection, journal and reconciliation writes without deleting or moving the existing Harness; re-enabling validates and reconciles the entire portable content under that single project consent. Structural conflicts remain actionable errors, not executable-resource approvals. Lilka never commits or pushes Harness changes automatically.

Bootstrap excludes Home from Harness filesystem migration. A legacy project with `not_checked` state is classified once using the same manifest/resource validator as creation: only a compatible own Harness is adopted, a foreign one remains pending review, and absent/invalid outcomes persist. Subsequent bootstraps skip unadopted or disabled projects, including legacy browser-resource cleanup, so a late malformed `.lilka` cannot prevent startup or be rewritten. Cleanup of an adopted, enabled Harness uses the same path and atomic-write guards as normal Harness access.

An explicit first activation persists `initializing` before filesystem writes, with sharing disabled. Location changes and overlapping activation actions are blocked until it finishes. A normal error restores the previous disabled state. After process termination, bootstrap recovers only this recorded attempt: it removes Harness atomic-write temporary files from dead writer PIDs inside the managed root/resources/events, preserving unrelated temporary files, live writers and symlinks. It then validates the result; a complete compatible own manifest may finish adoption, while an incomplete attempt remains disabled and can retry. This recovery does not discover or clean unrelated late Harness folders.

Sharing consent covers the complete Harness, including a foreign origin and subsequent resource updates. There are no per-resource or per-digest approval gates. Origin metadata remains provenance, while schema validation, filesystem containment and immutable integrity remain mandatory. Initial projection publishes `manifest.yaml` only after resources, events and Git preparation succeed, so an interrupted first attempt remains unconfigured and can retry after its filesystem problem is corrected.

Project snapshots use schema version 8. Provider and model metadata (name, base URL, billing mode, capabilities and auth-field shape) is portable; API keys and auth-field values remain local. Custom tools are projected to:

- `resources/tools/<id>/tool.yaml` (relative to the harness root);
- `resources/tools/<id>/src/**` for readable TypeScript or Python sources;
- `resources/tool-packs/<id>.yaml`.

Locally authored tools embed their portable definition and source. Marketplace tools and paid tools share only immutable reference, version, digest, public metadata and declared capabilities. Secrets, entitlement payloads, bindings, approvals, caches and paid package bodies remain local in SQLite or the harness root's `.runtime` and must never enter Git.

Executable Harness changes inherit the enabled project's sharing consent. Reconciliation still rejects symlinks, path escapes, undeclared or missing files, divergent source, duplicate refs, runtime-name conflicts and immutable digest changes. Imported declared agent permissions are preserved; unresolved, incompatible, suspended, entitlement-required or unconfigured tools remain non-executable through runtime readiness policy. Sharing does not add permissions absent from the source agent.


Snapshots V6 and V7 are migrated to V8 when read. V6 receives empty tool/tool-pack collections; legacy task comments receive empty execution scope fields. New exports always use V8.

Reexport preserves the durable references recorded during import for every portable collection, including messages and terminal steps. Conversation reapply updates mapped messages without replacing their IDs or deleting local additions. Legacy messages without mappings are adopted only when their conversation, role and creation time identify one candidate (or their content disambiguates it); ambiguous rows are preserved. Message references cannot alias another message or resource.

Every model referenced by an agent's execution sequence, including fallback-only models, belongs to the exported dependency set. Provider/model references retain their durable mappings on reexport. Sequence entries carry an authoritative portable `ref`; the legacy `id` remains readable for older snapshots. Import resolves the portable identity through destination mappings and rejects missing references before writing.

Provider catalog synchronization preserves model IDs referenced by agents (including legacy selections, sequences and fallbacks), preferences, Harness mappings and execution history. A temporarily absent remote model remains configured and reports the provider's error when used; loading it again permits retry with the same identity. Unused stale or duplicate rows can still be removed. Explicit deletion rejects configured dependencies and active model calls; completed execution history remains immutable and does not block an explicit deletion.

ACP requirements contain a stable reference, name and optional registryId; launch commands, arguments, environment and credentials remain local. The active account (or local desktop profile when signed out) owns registry-to-local-provider mappings in the Profile. These mappings apply at runtime and import across all projects. Explicit mappings take precedence over the same locally installed registry; a removed mapped target requires a Profile correction. Legacy project bindings remain a compatibility fallback for requirements without registry identity. Imports preserve the required registry in execution sequence metadata; execution resolves the effective backend without mutating the Lilka agent. A backend change clears incompatible native options and invalidates the warm fingerprint. Bindings are never exported in a Harness.


| Collection | Portable content | Local-only data or import requirement |
| --- | --- | --- |
| Project metadata / Git origins | Name, description, links and repository metadata | Local checkout paths and credentials |
| Providers / models | Names, endpoint, billing mode, capabilities, prices and auth-field names/targets/prefixes | API keys and auth values; imported providers require local configuration |
| Agents / agencies / commands | Prompts, configuration, templates and portable resource references | Local backend credentials and executable-resource approvals |
| Skills / MCPs / plugins | Skill content and declared resource requirements | MCP connection secrets, plugin installation and local approval |
| Tools / tool packs | Authored definitions/source; immutable version/digest references for Marketplace packages | Secrets, bindings, approvals, entitlements and paid package bodies |
| Project memories | No legacy memory payload in the portable snapshot | Operational/investigative stores and legacy profile, entry and scope-setting tables |
| Conversations / tasks | Messages, task state, comments and redacted execution traces | Private credentials and local attachment bodies |
| Recordings | Metadata such as duration, size and source types | Audio/video files |
| Triggers / improvements | Definitions and proposals for review | Imported triggers remain inactive until local review |
| Workspaces | Portable bundle, lineage, revision and promotion metadata | Local worktree paths and execution state that must be resolved on this machine |

### Opening shared workspaces

Imported bundle, lineage, revision-set and promotion records remain project-owned metadata. Import never checks out a branch, fetches Git objects or merges a promotion. The Work panel offers imported lineages for explicit opening. Both the lineage and its schema-v1 bundle inherit project sharing consent; the referenced commit must already exist in a repository discovered inside the configured project folder.

Opening reuses a checkout only when its branch and HEAD match the imported lineage, otherwise it creates a deterministic Lilka-managed worktree at the imported commit. An existing managed worktree whose HEAD has advanced is preserved and produces an explicit error; it is never reset. The selected workspace persists for the project, other repositories keep their current selections, and repeated opening of the same revision reuses the current selection. Local review navigation is separate from the persisted execution workspace.

### Commands in conversations

A Harness Command belongs to a project and is invoked per message; it is not a permanent Agent capability. The picker carries the command ID and origin, and the stream request captures the persisted conversation's project ID before asynchronous work. The server resolves command ownership against that conversation's project. A selected Harness command without a project, a foreign/deleted ID, or a renamed slash selection fails explicitly. Unselected slash text outside a project remains ordinary input.

Resolution runs Command → Skill → File once, over the expanded template and the supplied input. All `{{input}}` occurrences are replaced. Without the marker, input is appended after a newline; without a template, the request includes the command name, description and input. Manual leading-slash matching is case-insensitive, accepts space-named commands in their spaced, hyphenated or underscored form, and chooses the longest matching name at a complete boundary. Embedded slash text is not a command. File mentions introduced by either a command template or user input resolve relative to the persisted project folder; absolute paths and symlinks must remain inside that boundary. A missing project/folder fails explicitly before file content reaches a backend.

Expansion changes the user request; it does not promote template text to the agent's system prompt. Explicit skill/file contents are attached as user input parts and are not recursively expanded. Installed Skills are globally available; originProjectId records provenance rather than execution ownership. Explicit selection still governs use, and ambiguous names fail rather than preferring a project homonym. File directives introduced by a Skill stay inside the active project folder. Agent system instructions and memory/Knowledge context retain their separate assembly paths. Harness and ACP-native selections preserve their origins; native selections bypass Harness template resolution and require the selected primary ACP backend. If that backend fails, the native command fails visibly; it is not retried on another backend. Harness Commands retain the configured fallback sequence. The journal records original/effective prompts and command ID, project, name and template hash, preserving past evidence after edit or deletion.

### ACP warm-session identity

A warm session is bound to one project, conversation, agent and resolved workspace. Generation validates that binding against its server-owned execution scope before acquiring the connection; a foreign ID cannot select a different workspace or capability bridge. Reuse also checks the current agent prompt/name, project-resolved Skills and file contents, Knowledge bindings, MCP connection configuration and tool/plugin fingerprints. Changed configuration invalidates the old session and the request starts with a fresh connection. Metadata checks are asynchronous, so availability is checked again immediately before acquisition. The adapter also compares a SHA-256 digest of the actual instruction blocks before reusing a seeded connection. Changed project metadata, retrieved Knowledge, memory or task context requires a fresh session with retained conversation history; unchanged context retains the warm connection. Only the digest is cached, not another private-text copy. Heartbeat returns `ok: false` for an expired or invalidated session. The UI refreshes only that explicit state, preserving sessions on transient network errors and ignoring late responses for an already-replaced ID.

### Command tasks

`type=command` requires `projectId`, a command owned by that project and an `agentId` from the same project. Creation validates ownership before persistence/provisioning; execution validates it again before starting a backend. The selected agent determines internal or ACP execution.

Pending tasks resolve the current command template when started: editing or renaming a command affects future execution by its stable ID. Deleting the command makes pending tasks fail explicitly; it never converts them into raw prompts. Each executed request records original/effective prompts and the applied command ID, project, name and template hash in its context snapshot. Completed history retains that provenance after edit, deletion and restart.

## Change provenance and validation

Tool revisions are immutable by `ref + version + digest`. Editing produces a new revision; an increased capability set requires a new local approval. Manual update is the only update path. Deletion must fail while an agent, composition or pack depends on the tool unless the caller explicitly removes those references.

Use the Workshop test identity to exercise the same runtime policy as chat while keeping a separate trace. Before publishing or sharing, verify that no secret value appears in manifests, source, snapshots, logs, errors or traces. Run long suites through `bun run test:bounded -- <command>` and check for orphaned Bun, Electron, Vite and Lilka server processes after runtime or E2E validation.

### Perfil desktop isolado para validação

`LILKA_DATA_DIR=/caminho/absoluto` seleciona uma pasta própria para o runtime empacotado, perfil Electron (`electron/`) e logs (`logs/`). Sem a variável, o padrão continua `~/.lilka`. O caminho deve ser absoluto. Quando definido, o desktop inicia seu próprio backend e não reutiliza o servidor legado da porta 3000. Para uma cópia de dados de teste, defina também `LILKA_DATABASE_PATH` para o SQLite dessa pasta; nunca use o banco pessoal para fixtures destrutivas. O override não altera a instalação em `/Applications`.

### Copying an agent between projects

A copy creates one destination-owned agent per source lineage; importing again opens that existing copy without applying later source changes. Both import dialogs explain this before confirmation; there is no implicit second-copy or overwrite action. It preserves portable configuration and globally available backend references. Missing entries in the source execution sequence block a new copy before reservation or writes, including fallback entries hidden by hydration. The source remains unchanged.

Project-owned capabilities use existing durable Harness mappings only when the mapped entity has a different local ID and belongs to the destination. Custom tools also pass the normal readiness and review policy before creation. Unmapped, stale or foreign dependencies are omitted and counted in the report; copying never imports or approves them implicitly. Knowledge, agent memory, triggers, agencies, commands, conversations, tasks and history are omitted. ACP environment values are reset. Known credential-shaped text is redacted using the snapshot policy; credential-bearing legacy launch command/arguments are reset, and credential-bearing ACP options are omitted. The copy report lists affected fields and the UI asks for backend configuration review. Global provider bindings remain references to local configuration; their credentials are not duplicated into the agent.


### Private memory stores and automatic context

Automatic conversation context checks whether an operational store already exists before invoking its runtime. A missing store contributes no memory context and creates no directory or process. Explicit memory access still initializes a store under the server-fixed USER or PROJECT scope.

The gateway drains runtime diagnostics without logging their private contents. A closed MCP connection is removed from the cache; the next access reconnects, and a late close event from an old client cannot remove its replacement. The memory screen refreshes process status after overview success or failure, so a completed initial connection is shown as ready.

PROJECT stores remain in the canonical project folder at `.lilka/memory`. A local ignore file above both backends excludes their contents from the parent Git repository; the independent Git repository inside `ai-memory` retains its own versioning. Existing ignore text is preserved, final exclusions override earlier exceptions, and ignore-file symlinks are rejected. Startup adds this protection only to existing project memory folders and does not initialize missing stores.

### Delegated conversation history

Internal subagents and teams receive the authoritative execution project and conversation explicitly through every delegation depth. Agent ownership is not a substitute for the current execution context. Without an authoritative project, delegated conversation tools are omitted; renaming the current conversation also requires its explicit ID. Invalid SDK tool calls never initiate delegation. Subagents can complete up to eight SDK tool steps, allowing search → read → response; ending on tool calls without a final result emits a visible subagent error instead of silently returning empty text.

`search_conversations` searches every conversation in the active project and hydrates message content in batches. Ranking and message windows break timestamp ties by ID. `read_conversation_messages` returns `nextContentOffset` for truncated text; callers continue with the same `conversationId`, returned `messageId`, and `contentOffset`. Continuations apply the same project, exclusion and superseded-message checks as the first page.

Agency version snapshots share configuration with portable `entryStepRef` and `parentAgencyRef`; they do not share database identity, project ownership or hydrated step relations. Import binds those references to the destination before a version can be selected. Legacy local references are accepted only when their corresponding portable reference exists in the imported agency/project; otherwise validation rejects the snapshot before writes. Version selection remains a configuration operation, not historical graph restoration.

When older journal events used local UUID references, projection records explicit same-type `referenceAliases` in the manifest. Reconciliation resolves only schema identity/reference fields, leaving event bytes and message content unchanged. Aliases survive later projections and are covered by origin review of the manifest. Chains, cycles, cross-type redirects and non-UUID legacy identities are rejected.

Filesystem reconciliation merges imported resource definitions by portable identity and explicitly links imported agents/agencies to the destination project. Existing local definitions and links remain available, including their models/providers/MCPs/skills, so a partial import cannot remove the dependency closure from subsequent exports.

At bootstrap or refresh, an adopted project whose configured Harness now declares another origin returns to `pending_review`. Projection must leave that foreign content intact until explicit reconciliation; persisted adoption alone cannot authorize overwriting a replacement repository.

### Memory filesystem containment

Memory store preparation, metadata queries, ignore-file updates and Git initialization use the native directory-relative filesystem. Private backend roots have mode0700 on Unix. Ignore updates append through the opened no-follow file and preserve existing rules. A cached MCP process is bound to its resolved data directory; changing a project's configured folder closes the old binding and opens the new location without migrating old data. Status does not call a process ready for a different folder.

Memory engine processes use macOS sandbox-exec or the packaged Linux memory-sandbox launcher. The macOS profile uses the server-selected scope path without canonicalizing a replacement symlink. The Linux launcher requires Landlock ABI 3 or newer, captures the scope without following symlinks, binds the policy and working directory to that descriptor, and restricts only the engine and its descendants. Both allow writes only in the scope and reads from the scope, installed engine/Python and system runtime files. HOME/TMPDIR are scope-local, with Python user-site and bytecode writes disabled. Linux kernels without the required protection and other platforms, including Windows, return an explicit error; there is no unprotected fallback. Linux ARM64 gateway validation covers both real engines, USER/PROJECT isolation, restart, changed project folder, root replacement and local ONNX search. Windows execution remains unvalidated and unavailable. This is distinct from the cross-platform native filesystem/Git module. Gateway shutdown also cancels pending preparation, initialization and MCP handshakes, waits for process closure, and rejects new connections. Explicit disconnect allows a later new connection. Operational initialization has a 30-second deadline, SIGTERM followed by SIGKILL after one second when needed, and bounded diagnostic buffering.
