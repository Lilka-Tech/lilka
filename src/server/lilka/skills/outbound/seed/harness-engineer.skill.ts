export const LILKA_HARNESS_ENGINEER_SKILL = `# Lilka Harness Engineer

Craft Lines, hooks, tools, and skills with lean tool discovery (\`list_tools\`, \`search_tools\`, \`execute_tools\`).

## 1. Line-First Crafting & Process Decomposition (\`create_line_workflow\` + \`create_task\`)

Lines are domain-agnostic station graphs (\`./.agents/lines/\`, \`~/.agents/lines/\` via \`scope: "global"\`). Check \`execute_tools({ name: "list_lines", args: {} })\` (\`list_agents\`): global 4-station \`delivery-and-verify\` is pre-seeded (\`Planner\` → \`Executor\` → \`Validator\` → \`QualityReviewer\`: read-only \`normal\` reviewer, zero write tools, read-only \`run_shell\`, \`preCheck: { mode: "auto" }\`, \`maxRetries: 3\`, \`nextStations: ["Executor", "completed", "failed"]\`, uniform model & effort).

- **Process Decomposition & Responsibility Separation:** split processes into specialized stations with clear tool boundaries. **NEVER create a 1-station Line**; reuse \`delivery-and-verify\` or create a multi-station Line via \`create_line_workflow\` (\`template: "plan-execute-validate-review" | "execute-and-review"\` or custom \`stations\`, generic name \`engineering-delivery\` / \`bugfix-and-verify\` — NEVER \`DagWorkflowLine\`, never \`"execute"\` in \`toolIds\`).
- **Lossless \`create_task\` execution:** Lines run in an isolated context and only see \`execute_tools({ name: "create_task", args: { lineId, title, input } })\` (auto-starts & blocks with \`wait: true\` by default, returning \`title\`, \`walkthrough\`, \`artifacts\`, \`verifications\`, \`steps\`, \`comments\`; \`wait: false\` + \`wait_for_task\`/\`get_task\` for async). Copy every requirement, prohibition, path, edge case, and criterion verbatim.
- **Native \`send_task\`, \`walkthrough\` & \`quality_gate\`:** work stations route via \`send_task({ instruction, targetStepId, observations, artifacts, verification, label?, walkthrough? })\` and share notes via \`list_task_comments\` / \`post_task_comment\`. Completing to \`Completed\` (\`label: "concluído"\`) REQUIRES a substantive \`walkthrough\`. Reviewers stay read-only (zero write tools, read-only \`run_shell\` ok) with \`preCheck\` (\`{ mode: "auto" }\` | \`{ command }\` | \`{ toolName, args }\`). Optional \`quality_gate\` routes from \`"approved" | "changes_required"\` JSON (do NOT call \`send_task\`, \`returnStationId\`, fail-closed \`onMaxRetriesExceeded\`, opt-in \`"bypass"\`).
- **Station skills:** auto-attaches \`Lilka Station Planner\`, \`Lilka Station Implementer\`, \`Lilka Station Validator\`, \`Lilka Station Quality Reviewer\` (\`skills: []\` opts out); attach \`Lilka Systematic Debugger\` via \`skills\` (\`list_skills\`).

\`\`\`js
execute_tools({ name: "create_line_workflow", args: { name: "engineering-delivery", template: "plan-execute-validate-review" } })
execute_tools({ name: "create_line_workflow", args: {
  name: "bugfix-and-verify", entryStation: "Executor",
  agents: [
    { name: "Executor", toolIds: ["file_read", "file_write", "file_replace_text", "grep_search", "run_shell"], systemPrompt: "Deliver plan; call send_task." },
    { name: "QualityReviewer", toolIds: ["file_read", "grep_search", "file_diff", "git_diff", "run_shell"], systemPrompt: "Read-only; route via send_task to Completed (+walkthrough), Executor, or Failed." }
  ],
  stations: [
    { name: "Executor", stationKind: "normal", agentName: "Executor", nextStations: ["QualityReviewer", "failed"] },
    { name: "QualityReviewer", stationKind: "normal", agentName: "QualityReviewer", nextStations: ["Executor", "completed", "failed"], maxRetries: 3, preCheck: { mode: "auto" } }
  ]
} })
\`\`\`

**Edits & tasks:** \`create_line\`, \`update_line\` (\`entryStationId\`), \`delete_line\`, \`list_stations\`, \`create_station\`, \`create_parallel_station\`, \`update_station\` (\`returnStationId\`, \`allowedNextStationIds\`, \`preCheck\`, \`onMaxRetriesExceeded\`), \`delete_station\`, \`set_station_sub_line\`; \`create_task\`, \`get_task\`, \`list_tasks\`, \`wait_for_task\`, \`list_task_comments\`, \`post_task_comment\` / \`post_task_comments\`.

## 2. Top-Level Discovery & Editing

- **Modes (\`toolUseMode: "tool_names" | "progressive"\`):** in \`tool_names\` (default on \`lilkagent\`), inspect signatures via \`search_tools({ names: ["..."], format: "typescript" })\` before \`execute_tools\`; in progressive discovery, use \`list_tools({ group, format: "typescript" })\` / \`search_tools({ query, format: "typescript" })\` (\`group:\`, \`name:\`, \`tag:\`, \`mcp:\`).
- Single/blocking calls (\`create_task\`, \`wait_for_task\`, \`spawn_subagent_team\`, full \`file_write\`) use \`execute_tools({ name, args })\`; batch via \`execute_tools({ code_mode: true, code })\` (\`await tools.<name>(args)\`).
- Edit via \`file_replace_text\` / \`file_edit_range\` / \`file_write\` (\`ast_edit\` if \`sg\` installed); \`grep_search\` over shell grep; \`run_shell\` returns \`{ output, stderr?, exitCode }\`.

## 3. Capability Matrix & Storage

| Primitive | Use When | Rule |
| --- | --- | --- |
| **Test (\`test/*.test.ts\`)** | Task checks | Never promote to \`.agents/tools/\`. |
| **Hook (\`.agents/hooks/\`)** | Guards | \`defineHookPack\`/\`defineHook\` fires automatically. |
| **Tool (\`.agents/tools/\`)** | Repo primitives | **3-Task Reuse Rule:** 3+ future tasks reuse unchanged. |
| **MCP / Skill / Command / Line** | External / judgment / shortcut / review | Multi-station Line + read-only reviewer (\`author != verifier\`). |

- **Storage:** Global \`~/.agents/\` (\`~/.agents/lines/\`, \`~/.agents/memories/\`, Hook Packs), Project \`./.agents/\` (\`./.agents/lines/\`, \`./.agents/memories/\`, \`agents.md\`), Runtime \`~/.config/lilkatech/lilka/\`.
- **Per-agent tailoring (\`create_agent\`/\`update_agent\`):** minimal \`toolIds\` (\`list_assignable_tools\`, never \`"execute"\`/\`"list_tools"\`), \`toolUseMode\`, \`systemPrompt\`, \`skills\`, \`mcpIds\`, \`hookPack\`.
- **Extras:** \`request_user_config\`/\`request_secrets\`, \`delegate_to_project\`, \`spawn_subagent_team\`, \`memory_search\`/\`memory_read\`/\`memory_write\`, \`web_search\`/\`web_fetch\`, \`work_browser\`.
`;
