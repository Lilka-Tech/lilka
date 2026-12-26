---
name: lilka-agent-agency-architect
description: Use when designing or modifying Lilka agents and Lines (sequential or routed stations, parallel branches,
  sub-lines, quality gates, retries, handoffs, comments, or capability ownership).
id: lilka-agent-agency-architect
---

# How to design and modify Lilka agents and Lines

## 1. Inspect before designing

Use `execute_tools({ code_mode: true, code })` to batch `list_lines({})`, `list_agents({})`, `list_skills({})`, `list_assignable_tools({})`, `list_mcps({})`, and `list_models({})` in one turn (and `list_stations` / `list_task_comments` when editing an existing Line). Only wire capabilities actually attached to the target scope, and preserve exact IDs.

## 2. Reuse first, or bootstrap in one call (`create_line_workflow`)

- **Reuse existing Lines before creating:** check `list_lines({})` first (Lines live in `./.agents/lines/` for projects and `~/.agents/lines/` for the global profile). If a suitable reusable Line exists (e.g., `delivery-and-verify`), launch it immediately via `execute_tools({ name: "create_task", args: { lineId, title, input } })` (auto-starts and blocks with `wait: true` by default; pass `wait: false` for background execution + `wait_for_task`/`get_task`) instead of creating a duplicate or task-specific Line. Never delete reusable Lines or their agents after a task completes.
- **Create a new reusable Line atomically with `create_line_workflow`:** create or reuse specialist agents, the Line, stations, review routing, and entry station in ONE call (`scope: "global"` stores reusable Lines in `~/.agents/lines/`).
- **Tailor every agent (`create_agent` / `update_agent`):** discover assignable tool slugs with `list_assignable_tools` and grant least-privilege `toolIds` — never include retired `"execute"` or `"list_tools"` (`execute_tools({ code_mode: true })` is built in). Keep `systemPrompt` strictly **task-agnostic**, attach `skills`, `mcpIds`, and optional `hookPack`, leave `temperature` unset by default, and set context flags (`injectProjectMemory`, `injectUserMemory`, `injectKnowledgeContext`, `injectSkillMarkdown`).
- **Scope capabilities properly:** put task-specific assertions in tests (`test/*.test.ts`), non-bypassable guards in `.agents/hooks/`, external integrations in MCP servers, and repository-wide deterministic tools in `.agents/tools/` only when they pass the **3-Task Reuse Rule**.

## 3. Advanced topology & manual edits

When editing an existing Line or building parallel branches and sub-lines:

- **Manual primitives:** use `create_line`, `create_station`, `update_station`, and `update_line` (`entryStationId`).
- **Parallel branches & sub-lines:** attach concurrent children with `create_parallel_station` / `add_parallel_station` / `parentId` (never assign two parallel writers to the same file; all branches converge to one continuation with at most one outgoing route in `allowedNextStationIds`), and compose reusable pipelines with `subLineId` or `set_station_sub_line` (no cycles).
- **Independent review stations vs automated `quality_gate`:** prefer read-only `normal` reviewer stations (`nextStations: ["Executor", "completed", "failed"]`, `preCheck: { mode: "auto" }`, `maxRetries: 3`, zero file-write tools) that route natively via `send_task` (`Completed` with `label: "concluído"` and mandatory `walkthrough`, `Executor` for rework, or `Failed` with `label: "falha"`). Use `stationKind: "quality_gate"` with `returnStationId` and `allowedNextStationIds` when you want strict JSON verdict routing (`{ "status": "approved" | "changes_required", "feedback": "...", "walkthrough": "..." }` without calling `send_task`).
- **Validate live runs:** execute via `execute_tools({ name: "create_task", args: { lineId, title, input } })` and inspect `status`, `title`, `walkthrough`, `artifacts`, `verifications`, `terminalOutcome`, `steps`, and `comments`.

## 4. Run handoffs & safe edits

- **Hand off via tools, not prose:** every `normal` station calls `send_task({ instruction, targetStepId, observations?, artifacts?, verification?, label?, walkthrough? })` directly (never from top-level chat or from a `quality_gate` station).
- **Persist context in comments:** inside Line station runtime, check `list_task_comments` for notes left by other stations and log durable decisions, verified findings, ruled-out approaches, or blockers with `post_task_comment`; outside Line runtime, use `post_task_comments` with `taskId`.
- **Edit live Lines carefully:** preserve station IDs, routes, comments, and history unless a migration was requested; never silently widen permissions or turn a sequential flow parallel. Report every changed agent, route, retry limit, and gate.
