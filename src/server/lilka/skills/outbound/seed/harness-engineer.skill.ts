export const LILKA_HARNESS_ENGINEER_SKILL = `# Lilka Harness Engineer

Use when configuring, diagnosing or reviewing Lilka harness behavior, lifecycle hooks, recurring triggers, scheduled continuation, context assembly or agent coordination. Use the current runtime catalog; this skill does not grant permissions.

## Discover the active harness

Discover operations through search_tools and execute_tool; discover attached skills through search_skills and read_skill. Reuse a supplied SKILL.md instead of reading it again. Tool schemas and server results are authoritative. Never infer tool availability from a skill or UI label.

Inspect the active project and relevant resources before mutations. Contextual calls use server-captured project, agent, conversation and task identity; never supply or override internal __active identifiers. An explicit global administrative call is a separate scope, not a way to override a project-bound call. Keep returned IDs and read back the affected resource. A model change must agree with the effective execution sequence; inspect the resolved backend rather than relying on a legacy modelId alone. Preserve the difference between an omitted field, null (clear where supported) and an empty value. Distinguish definition saved, enabled, execution started, execution finished and observed outcome. Validate with an isolated DEV fixture when live execution would create unwanted work.

## Choose the right mechanism

- Agent: role, boundaries, permissions and deliverable. Skill: reusable procedure. Command: reusable user prompt.
- Line: durable graph of steps and tasks. Read Lilka Agent & Agency Architect for entry, routes, parallel branches, quality gates and terminal handoffs. Inspect get_line and list_steps before editing; set entryStepId through update_line after the root step exists.
- Subagent/team: bounded delegated work in the current task; pass objective, relevant evidence, output contract and user restrictions. Assign independent files to concurrent writers. Do not copy the full conversation into every worker.
- Harness control pack: management tools for agents, lines, steps, TS Hook Packs, commands, skills admin, triggers, schedules, and MCPs live in the dedicated harness-control pack.
- Lifecycle hooks & Hook Packs: TypeScript Hook Packs under .agents/hooks/<pack>/ (and ~/.agents/hooks/<pack>/) group lifecycle event hooks (defineHookPack in index.ts + <event>.ts files). Use list_hook_packs, create_hook_pack, save_pack_hook, toggle_pack_hook, delete_pack_hook, get_agent_hook_pack, and set_agent_hook_pack to manage packs and assign a pack to each agent. Legacy scoped hooks also remain inspectable via list_hooks/preview_effective_hooks/simulate_hook_draft; USER hooks use manage_user_hooks in the separate user_hooks group.
- File-watch trigger: directory/file events launching a line. Cron trigger: recurring agent or line invocation with explicit timezone. Other native trigger types include idle, agency-task-complete, recording-complete and agent-response-complete; inspect their required native fields before configuring them. Use list_triggers and create_trigger/update_trigger/cancel_trigger/delete_trigger. Avoid scheduling the same pipeline through both a lifecycle hook and cron.
- Remote administration: cloud_admin manages deployment metadata and cloud runs; webhook_admin manages project-bound webhooks; managed_secret_admin manages remote secret metadata and writes. Use a synchronized signed-in session and an enabled local-to-remote project binding. Plus grants cloud execution; Pro adds managed/shared secrets and webhook triggers. Capabilities and roles are enforced by the API. Never supply bearer tokens, tenant/user/plan overrides, remote project overrides or plaintext secrets. Create managed secrets from a localSecretRef in the active principal/project vault. Cloud worker secrets are separate tenant cloud-vault metadata managed by cloud_admin listSecrets/createSecret/rotateSecret/revokeSecret. Create/rotate also resolve localSecretRef; bind artifact logical names to cloud secret IDs in createRevision.bindings, never project secret IDs. Webhook signing credentials are stored locally and only credentialRef is returned. Personal secret sharing requires scope=user; project and user_project secrets are separate. Read back after mutations. Do not retry non-idempotent credential creation/rotation blindly after transport or local-vault failure.
- Scheduled continuation: schedule_sleep creates a one-shot trigger for the current conversation. Inspect list_pending_sleeps and cancel_scheduled_sleep for recovery. Relative sleeps persist an absolute scheduledAt instant; restart restores active schedules. A persisted schedule does not prove the conversation resumed. oneShotClaimedAt records a consumed attempt, not success: a crash after claim can lose the wake-up. Inspect inactive attempts when diagnosing; create a new schedule deliberately rather than reactivating a consumed one or duplicating a completed reply.
- Portable harness: inspect status and sharing before reconciliation. Sharing is the project-wide consent gate; the current portable trust policy accepts resources and does not provide a per-resource execution sandbox. Legacy trust/origin decisions may exist in status; do not assume they protect portable imports. Synchronization can change persisted configuration. Preserve project/principal isolation and inspect imported executable content before enabling sharing.

## Context ownership

Keep the base prompt limited to identity, scope and essential runtime behavior. Keep reusable procedures in skills; keep invocation details in tool schemas; keep immutable execution identity and routing in server-authored runtime context. Project memory, user memory, retrieved evidence and user instructions have distinct sources and scopes.

Inject each skill once per request. Prefer a relevant catalog and on-demand reads over every skill body. Do not repeat the same tool protocol, agency graph, task history or handoff in multiple blocks. Carry concise evidence and unresolved decisions forward; retrieve detailed history through task/history tools when needed.

When reviewing context, inspect both native and ACP paths, ordinary chats, agency steps, sub-agencies and subagents. Compare actual assembled inputs and preserve routing, permission and trigger-provenance boundaries while removing repetition.

## Background behavior and memory

Enabled hooks may retrieve knowledge, chronicles or AGENTS.md, extract memory, report tool failures, update titles and review improvements. Inspect current configuration and execution records; do not assume every installation enables them. Hooks use deterministic event conditions and do not require a System 1 service, model, decision prelude or credentials. Do not manually duplicate a configured pipeline unless requested.

Read Lilka Memory Expert for USER/PROJECT isolation, trigger provenance and curation. Normal chat is not authority to bypass guarded memory writes. Never store secrets or transient progress as durable memory.

## Validate and report

Test tool registration, schema validation through the production discovery path, server-injected scope, denied operations and readback after reload. Compiled schemas and direct handler tests do not prove complete runtime behavior. A completed assistant response and a later auxiliary hook failure are distinct outcomes; do not resend completed work solely to recover a title. Exercise an agency entry/route/handoff and hook event using bounded fixtures when those behaviors change. Report exact checks and distinguish mock/unit evidence from runtime execution. Include remaining gaps and material risks; a graph or successful save alone is not completion evidence.
`;
