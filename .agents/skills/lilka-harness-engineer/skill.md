---
name: lilka-harness-engineer
description: Use when configuring, extending, or diagnosing Lilka internals (storage boundaries, projects, agents,
  Lines/stations, TypeScript Hook Packs, triggers, scheduled continuation, native memory, Work Browser, remote admin, or
  context assembly).
id: lilka-harness-engineer
---

# Lilka Harness Engineer

## 1. Line-First Crafting & Composition (`create_line_workflow` + `create_task`)

- **Reuse or bootstrap once:** Lines are domain-agnostic collaborative station graphs (`./.agents/lines/` for projects, `~/.agents/lines/` with `scope: "global"`). Think through the process needed and separate distinct responsibilities across stations (NEVER create a 1-station Line). First check `execute_tools({ name: "list_lines", args: {} })` (`list_agents`); reuse pre-seeded 4-station `delivery-and-verify` (`Planner` -> `Executor` -> `Validator` -> `QualityReviewer`) or a matching Line, or create ONE permanent multi-station Line via `create_line_workflow` (`template: "plan-execute-validate-review"` or `"execute-and-review"`, generic workflow-role name like `engineering-delivery` or `bugfix-and-verify` — NEVER a single-task name like `DagWorkflowLine`), never passing `"execute"` in `toolIds`, then immediately invoke `execute_tools({ name: "create_task", args: { lineId, title, input } })` with the complete lossless request (Lines run in an isolated context and only see what `input` carries). `create_task` auto-starts and blocks by default (`wait: true`, returning `title`, `walkthrough`, `artifacts`, `verifications`, `steps`, `comments`); pass `wait: false` for background execution and follow up via `wait_for_task` / `get_task`.
- **Structured handoffs, native routing, comments & mandatory walkthrough:** work stations hand off via `send_task({ instruction, targetStepId, observations, artifacts, verification, label?, walkthrough? })` and share durable notes via `list_task_comments` / `post_task_comment`. In `delivery-and-verify`, `QualityReviewer` is a strictly read-only `normal` station (zero file-write tools, read-only `run_shell`, `preCheck: { mode: "auto" }`, `maxRetries: 3`, `nextStations: ["Executor", "completed", "failed"]`) that decides natively via `send_task`: `Completed` (`label: "concluído"` + **REQUIRED** substantive `walkthrough`), `Executor` (rework), or `Failed` (`label: "falha"`). Optional `stationKind: "quality_gate"` stations remain available for automated JSON verdict gates (`returnStationId`, fail-closed `onMaxRetriesExceeded: "fail"` or opt-in `"bypass"`, do NOT call `send_task`).
- **Built-in station skills:** `create_line_workflow` automatically attaches `Lilka Station Planner` (planning/spec), `Lilka Station Implementer` (execution), `Lilka Station Validator` (testing/validation), and `Lilka Station Quality Reviewer` (read-only adversarial review) when `skills`/`skillIds` are omitted (pass `skills: []` to opt out); attach `Lilka Systematic Debugger` explicitly for root-cause debugging stations, and browse all available system/workspace skills via `list_skills({})`.
- **Manual Line edits & async tasks:** use `create_line`, `update_line` (`entryStationId`), `delete_line`, `list_stations`, `create_station`, `create_parallel_station`, `update_station` (`returnStationId`, `allowedNextStationIds`, `preCheck`, `onMaxRetriesExceeded`), `delete_station`, and `set_station_sub_line` for edits/branches/sub-lines; use `create_task({ lineId, title, input, wait: false })` + `wait_for_task` / `get_task` / `list_tasks` / `list_task_comments` for async control (`post_task_comment` inside stations, `post_task_comments` outside).

## 2. Top-Level Tools (`list_tools`, `search_tools`, `execute_tools`)

- `list_tools({})` browses permitted groups; `list_tools({ group, format: "typescript" })` and `search_tools({ query, format: "typescript" })` (`group:`, `name:`, `tag:`, `mcp:`, or `names: [...]`) return compact TypeScript signatures by default.
- `execute_tools({ name, args })` runs one tool (required for `create_task`, `wait_for_task`, `spawn_subagent_team`; preferred for `file_write` on full files/backticks); `execute_tools({ code_mode: true, code })` batches `await tools.<name>(args)` and `Promise.all([...])` calls only (never arbitrary scripts or direct FS I/O).
- Prefer `file_replace_text` / `file_edit_range` / `file_write` (`ast_edit` for structural refactors when `sg` is available), and `grep_search` over shell grep (`run_shell` returns `{ output, stderr?, exitCode }`).

## 3. Choosing the Right Primitive

- **Test (`test/*.test.ts`):** task- or feature-specific assertions — never promote single-task checks into `.agents/tools/`.
- **Hook (`.agents/hooks/`):** non-bypassable lifecycle guards (`defineHookPack` / `defineHook`).
- **Project Tool (`.agents/tools/`):** deterministic repo-wide primitives passing the **3-Task Reuse Rule** (3+ future tasks reuse unchanged).
- **MCP Server:** external systems, stateful services, credentials, or third-party APIs.
- **Skill (`.agents/skills/`):** reusable engineering judgment, checklists, and methodology.
- **Command (`.agents/commands/`):** explicit user-invoked prompt shortcuts.
- **Line + read-only reviewer:** structural `author != verifier` separation with isolated context, `<line_context>` participant visibility, and bounded `maxRetries`.

## 4. Storage Boundaries & Per-Agent Tailoring

- **Global (`~/.agents/`):** global `lilkagent` and global agents, Lines (`~/.agents/lines/`), skills, Hook Packs, tools, commands, USER memory (`~/.agents/memories/`), `config.yaml`, `projects.yaml`.
- **Project (`./.agents/`):** optional project agents, Lines (`./.agents/lines/`), skills, Hook Packs, tools, commands, PROJECT memory (`./.agents/memories/`), `agents.md`.
- **Runtime-only (`~/.config/lilkatech/lilka/`):** SQLite databases, keys, caches, worktrees, Electron state. Never override `__active*` IDs; use `request_user_config` / `request_secrets` for credentials; use `delegate_to_project` from `~/`.
- **Per-agent tailoring (`create_agent` / `update_agent`):** discover tools via `list_assignable_tools` (minimal `toolIds`, never `"execute"` or `"list_tools"`), task-agnostic `systemPrompt`, `toolUseMode` (`"tool_names"` compact name array default on `lilkagent`, or `"progressive"` group-only discovery), `skills`, `mcpIds`, `hookPack`, optional `temperature`, and context flags (`injectProjectMemory`, `injectUserMemory`, `injectKnowledgeContext`, `injectSkillMarkdown`).

## 5. On-Demand Capabilities

- **Hook Packs:** TS lifecycle packs (`list_hook_packs`, `create_hook_pack`, `save_pack_hook`, `toggle_pack_hook`, `set_agent_hook_pack`).
- **Native Memory:** SQLite + Markdown in `~/.agents/memories/` (USER) and `./.agents/memories/` (PROJECT) via `memory_search`, `memory_read`, `memory_write`.
- **Web & Subagent Teams:** `web_search`, `web_fetch`, and 3+ disjoint-file subtasks via `execute_tools({ name: "spawn_subagent_team", args: { ... } })`.
- **Work Browser (Desktop):** `list_tools({ group: "work_browser" })` when running in Desktop mode.
