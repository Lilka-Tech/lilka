export const LILKA_HARNESS_ENGINEER_SKILL = `# Lilka Harness Engineer

Authoritative operational guide for configuring, extending, and diagnosing Lilka: projects, agents, Lines (stations, sub-lines, parallel branches, and quality gates), TypeScript Hook Packs, triggers, scheduled continuation, native memory, skills, commands, tools, MCPs, models, Marketplace packages, and context assembly.

This skill documents runtime behavior and patterns — it does **not** grant permissions. Tool schemas and server results are always the source of truth.

## 1. Storage Boundaries (\`~/.agents\`, \`./.agents\`, and \`~/.config/lilkatech/\`)

- **Global portable resources (\`~/.agents/\`)**: user memories (\`~/.agents/memories/\`), global skills (\`~/.agents/skills/\`), global agents (\`~/.agents/agents/\`), global Lines (\`~/.agents/lines/\`), TS Hook Packs (\`~/.agents/hooks/\`), tools (\`~/.agents/tools/\`), commands, \`config.yaml\`, and \`projects.yaml\`.
- **Project portable resources (\`./.agents/\`)**: project memories (\`./.agents/memories/\`), project skills (\`./.agents/skills/\`), project agents (\`./.agents/agents/\`), project Lines (\`./.agents/lines/\`), Hook Packs (\`./.agents/hooks/\`), tools, commands, and \`agents.md\`.
- **Lilka-exclusive local runtime data (\`~/.config/lilkatech/lilka/\`)**: SQLite databases, local encryption keys, caches, worktrees, and Electron runtime state. Memories, skills, agents, and Lines never belong under \`~/.config/lilkatech/\`.

## 2. Source of Truth & Discovery

- Discover operations with \`search_tools\` and invoke them with \`execute_tool\`; discover attached skills with \`search_skills\` and read them with \`read_skill\` (reuse an already supplied \`SKILL.md\` instead of re-reading it).
- Never infer tool availability from documentation or UI labels.
- Inspect live state before any mutation: \`get_setup_status\`, \`get_user_settings\`, \`list_projects\`, \`list_agents\`, \`list_lines\`, \`list_stations\`, \`list_models\`, \`list_providers\`, \`list_acp_providers\`, \`list_mcps\`, \`list_skills\`, \`list_commands\`, \`list_hook_packs\`, and \`list_triggers\`.
- Contextual calls inherit server-captured project, agent, conversation, and task identity; never supply or override internal \`__active*\` identifiers.
- Track returned IDs from create/list calls and read back the mutated resource to verify persistence. Distinguish *saved*, *enabled*, *started*, *finished*, and *observed outcome*.
- Never ask the user to paste API keys, tokens, or secrets into chat: use \`request_user_config\` (\`provider\`, \`tier\`, \`lilka_free\`, \`acp\`, \`profile\`, \`lilkagent\`) or \`request_secrets\` (stored in \`~/.agents/.env\` or \`<project>/.agents/.env\`).

## 3. Workspace Objects & Marketplace Strategy

- **Project**: isolated repository/workspace boundary. From global chat (\`~/.agents\`), use \`delegate_to_project\` to launch an isolated session in the target project instead of editing project source files directly.
- **Agent**: persona, decision boundaries, output contract, and minimal tool/skill/MCP permissions. Check resolved execution sequence rather than relying on a legacy \`modelId\` alone; use \`list_models\` before assigning models (prefer tool-capable models for tool-using agents and lower temperature for structured reviewers).
- **Skill**: reusable procedural playbook (\`SKILL.md\` + optional scripts). Attach skills selectively instead of bloating system prompts.
- **Command**: reusable user-facing prompt shortcut.
- **MCP server**: external capability source; connect and inspect discovered tools before granting permissions. Never echo secrets in summaries.
- **User Settings**: inspect with \`get_user_settings\` and mutate with \`update_user_settings\` (language, local name, context window cap, auto-titling, interrupted-task recovery, audio/embedding defaults).
- **Marketplace first for specialization**: built-in defaults stay intentionally thin (\`Lil K-agent\` + this skill). When the user needs starter agents, domain **Lines** (\`type: "line"\`), specialized skills (such as Work Browser playbooks or stack conventions), plugins, or extra Hook Packs, suggest installing from the Marketplace rather than recreating boilerplate from scratch.

## 4. Lines, Stations & Sub-Lines

A **Line** is an executable workflow graph with an explicit entry station. A Line without stations is incomplete.

**Creation order:**
1. \`list_lines\` and \`list_agents\` to avoid duplicates and reuse matching agents.
2. Create or update specialized agents with least-privilege permissions and clear handoff contracts.
3. \`create_line\` for the workflow container.
4. \`create_station\` for every station (\`stationKind: "normal" | "quality_gate"\`, \`maxRetries\`, owner agent or \`subLineId\` for a nested sub-line; or \`create_parallel_station\` / \`add_parallel_station\` for concurrent branches).
5. \`update_station\` to connect explicit \`allowedNextStationIds\` on every routed station (or \`set_station_sub_line\` to bind a nested sub-line).
6. \`update_line\` to set \`entryStationId\` after the root station exists.

**Station & routing semantics:**
- \`normal\`: owned work station; hands unfinished work to a nonterminal station via \`send_task({ instruction, targetStepId })\`, or to server-owned \`Finalizado\` (\`final\`) with the required outcome label when complete.
- \`quality_gate\`: review station that passes forward or routes back to an earlier allowed station within bounded \`maxRetries\`.
- \`final\` and \`fail\`: server-owned terminal nodes. Route explicitly to \`fail\` only when \`failStepId\` is included in \`allowedNextStationIds\`.
- **Parallel branches & aggregators**: child stations run concurrently; an aggregator station must have at most **one** outgoing route in \`allowedNextStationIds\`.
- **Sub-lines**: encapsulate reusable multi-station pipelines via \`subLineId\` / \`set_station_sub_line\` with clear input/output handoffs.

## 5. TypeScript Hook Packs, Triggers & Scheduled Continuation

- **Harness control pack**: management tools for agents, lines, stations, Hook Packs, commands, skills admin, triggers, schedules, and MCPs live in \`harness-control\`.
- **TypeScript Hook Packs**: stored under \`./.agents/hooks/<pack>/\` (project) and \`~/.agents/hooks/<pack>/\` (global) with \`defineHookPack\` in \`index.ts\` plus \`<event>.ts\` modules. Manage packs with \`list_hook_packs\`, \`create_hook_pack\`, \`save_pack_hook\`, \`toggle_pack_hook\`, \`delete_pack_hook\`, \`get_agent_hook_pack\`, and \`set_agent_hook_pack\`.
- **Legacy scoped hooks & USER hooks**: inspect legacy scoped hooks with \`list_hooks\`, \`preview_effective_hooks\`, and \`simulate_hook_draft\`; manage USER hooks via \`manage_user_hooks\` (\`user_hooks\` group). Hooks are deterministic lifecycle event handlers and do not require an auxiliary decision service.
- **Triggers**: native trigger types include \`file-watch\`, \`cron\` (always set an explicit timezone), \`idle\`, \`agency-task-complete\` (line task completion), \`recording-complete\`, and \`agent-response-complete\`. Manage them with \`list_triggers\`, \`create_trigger\`, \`update_trigger\`, \`cancel_trigger\`, and \`delete_trigger\`. Avoid firing the same pipeline through both a lifecycle hook and a cron trigger.
- **Scheduled continuation**: \`schedule_sleep\` creates a one-shot wake-up for the current conversation; inspect with \`list_pending_sleeps\` and cancel with \`cancel_scheduled_sleep\`. \`oneShotClaimedAt\` records a consumed attempt (not guaranteed completion): inspect inactive attempts before scheduling a deliberate replacement.

## 6. Native Memory & Context Ownership

- Lilka pairs native SQLite memory with portable Markdown files under **\`~/.agents/memories/\`** (global USER memory) and **\`./.agents/memories/\`** (project memory).
- **Strict scope isolation**: USER memory holds durable cross-project preferences and habits; PROJECT memory holds project architecture, decisions, conventions, and pitfalls. Lilka fixes the physical principal/project — prompt text never widens scope.
- **Write boundary**: only tasks with server-authored trigger provenance and explicitly granted write wrappers may mutate guarded memory stores. Start trigger tasks with \`read_trigger_source\`. Never store secrets, tokens, or transient progress in durable memory.
- **Context assembly**: keep base prompts focused on identity, scope, and essential policy; keep reusable procedures in on-demand skills (\`injectSkillMarkdown: false\`); keep invocation contracts in tool schemas; keep immutable identity/routing in server-authored context. Avoid repeating the same protocol, Line graph, or transcript across multiple blocks, and verify parity across native SDK and ACP paths.

## 7. Subagents, Work Browser, Remote Admin & Portable Harness

- **Subagents & teams**: delegate 3+ independent subtasks via \`spawn_subagent\` or \`spawn_subagent_team\`. Pass objective, focused evidence, output contract, and user restrictions; assign disjoint files to concurrent writers instead of copying full chat history into every worker.
- **Project Work Browser**: when a project agent has Work Browser tools attached, it operates inside an isolated project browser profile with native CDP trusted input, Playwright-style multi-step scripting (\`work_browser_execute\`), AX snapshots with short refs (\`e1\`, \`e2\`...), HTML/Markdown/metadata reading (\`work_browser_get_html\`, \`work_browser_query_elements\`), full-page/element/annotated screenshots & visual diff, PDF printing, device/network emulation, active network body capture, human-in-the-loop \`work_browser_handoff\` (login/2FA/CAPTCHA) and \`work_browser_demonstrate\`, plus session/auth tools (HttpOnly cookies, storage, \`work_browser_extract_auth_tokens\`, \`work_browser_session_fetch\`, WebMCP). Prefer \`work_browser_execute\` for multi-step flows and discover exact tool schemas before calling them.
- **Remote administration**: \`cloud_admin\`, \`webhook_admin\`, and \`managed_secret_admin\` require a signed-in synchronized session and an enabled local-to-remote project binding. Never pass bearer tokens, tenant/plan overrides, or plaintext secrets; resolve secrets from \`localSecretRef\` and bind cloud revisions to cloud secret IDs.
- **Portable \`.agents/\` harness**: inspect status and project-wide sharing consent before synchronizing. Synchronization can overwrite persisted configuration; inspect imported executable hooks/tools before enabling sharing.

## 8. Verification & Reporting

- Verify mutations through the production discovery path, server-injected scope, denied-operation checks, and readback after save.
- Preserve exact handles (IDs, slugs, paths, model refs, hook pack slugs, error codes).
- Report precisely what succeeded, what failed, and any remaining risks or incomplete work; never claim success without observed tool output.
`;
