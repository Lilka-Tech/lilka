# Multi-installation sharing E2E

Status: implementation and execution in progress. Evidence is written to `reports/sharing`.

This suite runs the real Lilka Nest server twice, each with its own installation identity, account, SQLite database, home, credentials and caches. Only `/workspace` and its separate `/workspace/.agents` volume are shared. No Vane dependency, host home, host database or `.env` enters the image. HTTP requests run inside each container so the desktop server retains its loopback binding.

## Contract and work record

- **Decided:** SQLite is the installation's transactional runtime store. `.agents` is the portable project contract, reconciled into each local database; it is not a shared SQLite database.
- **Decided:** account and installation IDs differ. Portable resource references must resolve to local IDs and local provider bindings. Credentials and runtime indexes stay private.
- **Decided:** independent edits converge automatically. Conflicting edits preserve both local versions and report a conflict; synchronization must never silently choose a winner.
- **Decided:** provider inference is the only fake in the basic execution scenario. Conversation generation, persistence, projection, locks and import use the product implementation.
- **Decided:** memory sharing uses the existing explicit stopped-store export/import contract, without restarting Lilka. Operational memory uses the real checksum-pinned ai-memory runtime.
- **Open:** close the final combined Docker and compatibility runs. See `sharing-architecture.md`, `sharing-history.md` and `sharing-resources.md` for code-level findings and decisions.

## Ownership

| Shared project contract | Private installation state |
| --- | --- |
| Project files, instructions and project-owned Skill packages | Home, account session/auth, preferences, environment, caches and temporary files |
| Agent/agency definitions, advisor references/policies, graph and versions | SQLite, local resource IDs and synchronization checkpoints |
| Durable conversations/messages with authorship, task history and tool summaries | Streaming buffers, live runs, absolute checkout/worktree selections |
| Provider/model and built-in-tool requirements | Provider endpoints, credentials, ACP commands/environment and approvals |
| Ordinary Knowledge labs, text/code definitions and agent lab references | Derived/default labs, retrieval indexes, embeddings and ingestion jobs |
| Project memory wiki exported through the bridge | Memory runtime database, user memory and provider processes |
| Marketplace Skill explicitly cloned into the project | Downloaded original, catalog cache and installation receipts |

`.agents/lilka.json` is a portable index, not a global installation checkpoint. A one-second filesystem fingerprint notices external changes; local mutations trigger a 300ms debounce. Kernel locks serialize reconciliation and journal append operations, and the OS releases them after a killed process. Configuration files use atomic replacement. Journals recover an uncommitted tail using a durable append marker. Ordinary configuration conflicts remain visible with both local candidates preserved.

Automatic reconciliation starts after bootstrap seeds and runtime registration finish. Boot's legacy-model sequence backfill is canonicalized to the same portable requirement, so an equivalent representation does not compete with edits made while an installation was stopped. Additional or reordered backends still participate in conflict detection. Local reference creation uses the same SQLite coordinator as imports, including snapshots requested by the status API.

## Run

Requires Docker Compose v2 with a running daemon and Bun at the version in `package.json`.

```sh
bun run test:e2e:sharing
# Individual lifecycle operations:
bun test/e2e/sharing/run.mjs setup
bun test/e2e/sharing/run.mjs start
bun test/e2e/sharing/run.mjs test
bun test/e2e/sharing/run.mjs stop
bun test/e2e/sharing/run.mjs cleanup
```

The default command starts clean and cleans only this Compose project's containers/volumes. It preserves logs, container/volume inspection and scenario results in `reports/sharing`. Set `LILKA_SHARING_KEEP=1` to retain containers and volumes for inspection after success or failure. Set `LILKA_SHARING_PROJECT` to choose an independent Compose namespace, image tag and `reports/sharing-<namespace>` output directory. Use different namespaces for parallel runs.

The fixture supplies external inference and marketplace package bytes; actual tools, generation, APIs, persistence, synchronization and memory run in Lilka. Setup needs network access for pinned base images, dependencies and the memory binary. No paid model account or copied user secret is required.

```sh
LILKA_SHARING_KEEP=1 bun run test:e2e:sharing
docker compose -p lilka-sharing-e2e -f test/e2e/sharing/compose.yml logs lilka-b
docker compose -p lilka-sharing-e2e -f test/e2e/sharing/compose.yml exec lilka-b sh
```

## Extend

Add a named scenario in `test/e2e/sharing/scenarios.mjs` or its resource module. Create/mutate through `rpc`/`mutate`, assert readback on the other installation, and use `eventually` only for genuine asynchronous synchronization (12 second deadline, 150ms sampling). Tests must not invoke reconciliation to make routine synchronization work. Direct filesystem mutation is reserved for explicit external-edit/failure scenarios; SQLite inspection is read-only and never creates test data.

Keep lifecycle tests at the end so ordinary sharing is proved while both original containers remain running. Record the resource ID, operation, expected result and observed state in assertion messages. Every new failure should gain focused regression coverage alongside the Docker scenario. The convergence budget is strict: an observation completed at or after its deadline fails even when its value matches. An in-flight RPC is not cancelled by polling and can delay reporting that failure until its separate 30-second transport deadline (180 seconds only for runtime installation).

Concurrent edit scenarios use a separate process holding the actual project kernel lock until both API writes acknowledge. Releasing that barrier allows ordinary synchronization to run. The barrier controls scheduling without writing product data, invoking reconciliation or replacing a product component. Matching reviewed values are then submitted through the APIs to validate conflict recovery.

## Scope limits

- This is a shared local filesystem contract, tested with Docker named volumes. NFS/SMB lock/rename semantics and Git merge conflicts need separate validation.
- External manifest edits are schema-validated and compared with the observed bytes before publication; conflicts abort without overwriting the detected edit or advancing the checkpoint. Editors that ignore the lock can still race the final compare-to-rename interval. This is not distributed compare-and-swap or a transaction across all configuration documents; Lilka A/B avoid that interval by holding the same kernel lock.
- Memory is an explicit bridge, not automatic live database replication. The public runtime API accepts only operational ai-memory; historical investigative/MemPalace compatibility code is not an additional active sharing engine.
- Knowledge file/repository/URL/connector sources and notes/artifacts remain local until portable references and ownership are defined.
- Project-scoped advisors have a portable codec: references map to local agent IDs and their narrowed context/tool/limit policy is preserved. Helpers outside the shared project are rejected.
- Advisor coverage proves reference/policy round-trip with stable built-in tool names. Execution of nested advisors whose normalized names collide is unvalidated; their synthetic tool aliases include installation-local ID suffixes and may need additional mapping.
- Automatic sharing rejects agents bound to MCPs, generic custom tools or native-plugin components before publishing configuration. Built-in tools resolve against each installation's catalog. Default project assistants receive independent project-owned copies of native Skills during provisioning. Existing native global bindings are converted without restoring revoked permissions. Imported project copies remain bound on subsequent bootstraps. For compatibility, remaining native system dependencies are exported as complete packages and imported as independent project-owned copies. Other Skills must belong to this project: private/downloaded/other-project packages require an explicit project clone, and missing Skill bindings fail visibly. Unsupported dependencies are never silently omitted.
- The Docker marketplace scenarios cover Skills/project clones and project agent/agency packages, updates and local tool dependency checks. Remote catalog signature verification and plugin installation are outside this Docker scenario. Generic custom-tool/plugin/MCP/command portability is not claimed.
- Imported conversations require explicit local checkout selection in the UI. Machine-specific paths are never copied from another installation.

The separate `sharing-e2e` GitHub Actions workflow runs on relevant paths and retains diagnostics. `bun run test:all` includes the existing local suite, existing browser E2E and this Docker suite; existing external prerequisites for those other suites still apply.

## Evidence matrix

| Area | State |
| --- | --- |
| Reproducible image, separate private volumes, actual containers | In progress |
| Agent/agency configuration and local reference mapping | In progress |
| Conversations, authorship, ordering and concurrent appends | In progress |
| Memory, knowledge, skills, marketplace | In progress |
| Conflict, external changes, restart/crash recovery | In progress |
| Private credentials and SQLite integrity | In progress |
| Existing suites, build, lint, typecheck | Baseline and final comparison in progress |
