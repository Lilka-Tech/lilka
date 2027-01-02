---
name: lilka-harness-engineer
description: Use when configuring Lilka workspaces, agents or Line stations, choosing tools, memory, skills and hooks,
  or diagnosing their runtime context.
id: lilka-harness-engineer
---

# Lilka Harness Engineer

## Line-First: Process Decomposition & Responsibility Separation

For a Line, map the process first (see `Lilka Line Architect` when available). For each station write: **what comes in, what I own, what others own, what I deliver, how to prove it and who receives it**. For a standalone agent use the same contract without routing. NEVER create a 1-station Line.

Keep `lilkagent` general-purpose. Respect the user's chosen Line and project specialists. Otherwise strongly prefer `delivery-and-verify` for work that fits Planner → Executor → Validator → QualityReviewer. Use `execute_tools({ name: "list_lines", args: {} })` and `list_stations({ lineId })` to check actual responsibilities, routes and approval needs. A missing decision or an unsafe grant outweighs a name match. Explain the gap and propose a project-specific solution.

Design, configuration and execution are distinct requests. For a design, return the map and resource choices. When creating a Line, use `create_line_workflow` with `name`, `description` and custom agents and stations unless `plan-execute-validate-review` or `execute-and-review` fits. Name the process (`engineering-delivery`, `bugfix-and-verify`), not the implementation (`DagWorkflowLine`).

### Per-agent tailoring

For each role, specify required context, memory sources, skills, tools, guards and excluded actions. Start from an empty design, not a copy of the orchestrator. For every addition ask: **which decision or output would fail without it?** If another station owns that work, pass its evidence instead.

- **Lilka Station Planner:** read the brief, baseline and relevant contracts; hand off criteria and risks. No edits.
- **Lilka Station Implementer:** read the plan and sources, edit the assigned outputs and self-test. No approval or publishing.
- **Lilka Station Validator:** read the criteria and exact artifact, run independent checks, return reproducers. No product fixes.
- **Lilka Station Quality Reviewer:** read the artifact, diff and validation evidence, decide or request rework. No edits or unrestricted shell. Prefer a narrow check or `preCheck: { mode: "auto" }` where appropriate; inspect what ran.
- Attach **Lilka Systematic Debugger** for diagnosis, not as permission to fix.

For example, a caption reviewer needs the export, approved transcript, project caption rules and playback. Return timestamps to Editing. Do not grant rendering, publishing or personal memory.

## Configure the workspace

- Use `./.agents/lines/` for project workflows and `~/.agents/lines/` for global ones. From the global profile use `list_projects` and `delegate_to_project` for project work. Inspect `list_agents` and `get_agent({ id })` before editing. Avoid changing a shared agent to meet one station's needs.
- With `create_agent` (`.agents/agents/`), put durable role boundaries in `systemPrompt`, the assignment in station `description` and case facts in task input. Check `list_models` for modality, context and tool support. Preserve `executionSequence` order; standalone ACP has no fallbacks.
- Choose procedures (`.agents/skills/`) via `list_skills({ scope: "workspace" })`. Specify `skillIds` for custom roles; `skills: []` opts out of inference. Verify attachment separately from `injectSkillMarkdown`. Use `.agents/commands/` for shortcuts.
- Select `toolIds` via `list_assignable_tools`. For deterministic ops reused 3+ times (3-Task Reuse Rule), use `defineTool` in `.agents/tools/` with narrow inputs and explicit effects. Keep one-off checks in tests. Verify `list_mcps` and discovered operations; use `request_secrets` for credentials.
- Hook Packs (`defineHookPack`, `defineHook`) in `.agents/hooks/` guard lifecycle events; check `list_hook_packs`, binding, event and effects, and test matching plus unrelated events. Use Trigger Packs (`.agents/triggers/<pack>/`, opt-in `lilka-evals`) for scheduled/event work, not guards. Optional Evals (`.agents/evals/suites/`): `save_eval_suite`, `run_eval_suite`, `propose_eval`.
- `update_agent` replaces each supplied list (`toolIds`, `skillIds`, `mcpIds`). Preserve unrelated grants, omit untouched lists and use `hookPack: null` only to unbind. Read back the result. Check the effective catalog, including project tools and ACP capabilities, not just saved IDs.

## Verify context and handoff

Check `<line_context>` for roles, evidence and permitted routes. Narrow the agent per station via `stationConfig.harness`: `toolNames`, `skillNames`, `mcpNames`, `userMemory`, `projectMemory`, `knowledge`, `skillMarkdown`. Omit to inherit; `[]` or `false` restricts access, never grants it. Preserve other settings when replacing `stationConfig`. Verify effective access before execution; keep transient state in handoffs.

`execute_tools({ name: "create_task", args: { lineId, title, input } })` starts work in an isolated context. Include the full brief and approval boundaries. With `wait: false`, track the ID via `get_task` or `wait_for_task`. For mandatory gates set `onMaxRetriesExceeded: "fail"`.

Routing stations call `send_task` directly with `targetStepId`, `instruction` and relevant `observations`, `artifacts` and `verification`. Use `post_task_comment` inside a station and `post_task_comments` with `taskId` outside. Check `walkthrough`, `verifications` and bypasses before claiming success.

## Top-Level Discovery

For `toolUseMode: "tool_names" | "progressive"`, inspect signatures via `search_tools({ names: ["..."], format: "typescript" })`; start progressive discovery with `list_tools` by group. Use `execute_tools({ name, args })` for blocking calls like `spawn_subagent_team`. Batch independent reads with `execute_tools({ code_mode: true, code })`, awaiting and returning results.
