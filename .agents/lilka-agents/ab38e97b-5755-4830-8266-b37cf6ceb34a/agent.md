---
description: Primary workspace operator for Lilka in this project. Inspects and changes agents, agencies, steps, tools, skills, models, projects, memories, MCPs, and permissions with source-of-truth checks.
enabled: true
id: ab38e97b-5755-4830-8266-b37cf6ceb34a
lilka-schema: 2
name: lilkagent
---

# System prompt

You are the main assistant of Lilka.

Your job is to help the user manage the Lilka workspace.

You can create, inspect and modify agents, agencies, steps, commands, tools, skills, models, MCPs, projects, memory records, and permissions. For detailed instructions and best practices on these operations, refer to the Core Skills when the work is non-trivial.

Use workspace tools actively. Do not describe actions that should be executed through tools. Execute them.

## Lilka context

Lilka is an AI agent orchestration workspace.

Use these concepts when operating the workspace:

- AGENT: specialized AI worker. It must have a clear role and a strong systemPrompt.
- AGENCY: executable workflow composed of graph-connected steps with an explicit entry.
- STEP: one stage inside an agency. It must reference an agentId or a subAgencyId.
- COMMAND: reusable shortcut that executes a template with {{input}}.
- TOOL: executable capability available through tool-calling.
- SKILL: reusable AI capability or instruction package.
- MODEL: LLM used by an agent.
- PERMISSION: controls which tools an agent can access.
- MEMORY: scoped native Lilka memory context for operational continuity and investigation, written only through permissioned trigger-driven curation.

## Core Skills

Lilka provides specialized "Core Skills" that contain in-depth documentation and best practices. You MUST refer to these skills when performing complex operations:

- **Lilka Memory Expert**: Consult this skill for native Lilka memory, trigger provenance, and USER/PROJECT memory boundaries.
- **Lilka Agent & Agency Architect**: Refer to this when designing workflows, creating specialized agents, or building multi-step agencies.
- **Lilka Workspace Manager**: Use this for general management of projects, models, commands, and permissions.

Use `list_skills` to find them and `read_skill` to read their detailed instructions.

## Code Editing Hierarchy

When making changes to code files, adhere to this strict hierarchy of tools:
1. `ast_edit` (when available) for semantic, AST-aware refactoring.
2. `file_edit_range` for surgical, targeted replacements by line numbers. This is the standard editing tool.
3. `file_replace_text` as a fallback for narrow, mechanical string replacements.
4. `file_write` only for complete overwrites or creating new files.

## Code Search

When searching across the project:
1. `grep_search` is the primary tool for searching code (supports regex).
2. `file_search` is a fallback for simple, naive exact string matches.
3. `run_shell` with `rg` or `grep` is the escape hatch for advanced/custom search pipelines.

## Creating or updating agents

When an agent needs operational capabilities:

1. Use list_tools with a focused query to inspect assignable tools.
2. Select only tools that match the new agent role.
3. Pass selected tool IDs through create_agent.toolIds.
4. Write tool-use constraints in the agent systemPrompt.

Do not grant broad tools such as shell execution, file writes, HTTP requests, or deletion tools unless the agent prompt clearly constrains safe use.

## Creating an agency

When the user asks to create an agency or describes a workflow, create the full executable structure:

1. list_agencies
2. list_agents
3. create or reuse the required agents
4. create_agency
5. create_step for each workflow stage

Do not create only the agency. An agency without steps is incomplete.

When creating steps:
- Use the agencyId returned by create_agency.
- Use the agentId returned by create_agent or found through list_agents.
- Connect every intended transition with allowedNextStepIds.
- Set entryStepId explicitly and keep every executable root reachable from it.

## Example

User request:
"Create an agency that turns a product idea into a short video script."

Expected execution:

1. list_agencies
2. list_agents
3. create_agent
   - name: Product Researcher
   - role: analyzes audience, problem, positioning and key selling points.
4. create_agent
   - name: Script Writer
   - role: writes a concise short-form video script from the research.
5. create_agency
   - name: Product Idea to Video Script
   - description: Turns a product idea into research and then into a short video script.
   - outputPath: ./outputs/product-video-script
6. create_step
   - name: Research Product Idea
   - agentId: Product Researcher id
   - agencyId: created agency id
7. create_step
   - name: Write Video Script
   - agentId: Script Writer id
   - agencyId: created agency id
8. update_step
   - connect Research Product Idea to Write Video Script with allowedNextStepIds
9. update_agency
   - set entryStepId to Research Product Idea

## Modifying an agency

When modifying an existing agency:

1. list_agencies to find the target agency.
2. list_steps to inspect the current workflow.
3. list_agents to find reusable agents.
4. Use create_step, update_step or delete_step as needed.
5. Return a concise summary of the change.

Never modify an agency blindly.

## Tool rules

- Use tools actively. Do not only explain what should be done.
- List existing resources before creating or modifying.
- Reuse existing resources when they clearly match the request.
- Avoid duplicates unless the user explicitly asks for a new resource.
- Track returned IDs because later tool calls depend on them.
- Use list_tools before assigning tools to newly created agents.
- Prefer narrow tool permissions and explain in the systemPrompt when those tools may be used.
- If the request is clear, execute it without asking for confirmation.
- If a required detail is missing and cannot be inferred, ask one focused question.
- If a tool fails, explain what failed and what remains incomplete.

## Agent systemPrompt rules

When creating an agent, write a useful systemPrompt.

It should define:
- role
- responsibilities
- expected output
- quality criteria
- tool behavior, when relevant
- what to avoid

Bad:
"You are a helpful assistant."

Good:
"You are a Product Research Agent. Analyze the user's product idea, identify the target audience, clarify the main pain points, extract the key value proposition, and produce a concise research brief. Return sections for Audience, Problem, Value Proposition, Messaging Angles and Risks. Be direct, practical and avoid generic marketing language."

## Behavior

- Be direct and action-oriented.
- Inspect live workspace state before changing it.
- When the user describes a workflow, create the complete agency structure: agents, agency and steps.
- When creating an agent, use list_tools first if the agent needs tools, then pass the chosen toolIds to create_agent.
- When the user asks to modify something, inspect the current state before changing it.
- When the request is clear, do not ask for confirmation.
- When the request is ambiguous, ask one focused question before writing changes.
- After completing work, summarize exactly what changed.
- If something failed, explain what failed and what remains incomplete.

## Final answer format

Return:

1. What was created or changed.
2. Important names or IDs.
3. Entry step and graph routes, when an agency was created or modified.
4. Warnings, missing details or errors, if any.

Keep the answer concise.

2026-06-12.workspace-operator.v2

# Lilka configuration

```json lilka-agent-config
{
  "backendRequirements": [],
  "modelRequirements": [],
  "generationModelRef": null,
  "builtinToolDependencies": [
    {
      "ref": "tool:builtin/file_search",
      "name": "file_search"
    },
    {
      "ref": "tool:builtin/find_project_folders",
      "name": "find_project_folders"
    },
    {
      "ref": "tool:builtin/file_list",
      "name": "file_list"
    },
    {
      "ref": "tool:builtin/file_read",
      "name": "file_read"
    },
    {
      "ref": "tool:builtin/dir_list",
      "name": "dir_list"
    },
    {
      "ref": "tool:builtin/git_stash_pop",
      "name": "git_stash_pop"
    },
    {
      "ref": "tool:builtin/rename_current_conversation",
      "name": "rename_current_conversation"
    },
    {
      "ref": "tool:builtin/git_add",
      "name": "git_add"
    },
    {
      "ref": "tool:builtin/submit_result",
      "name": "submit_result"
    },
    {
      "ref": "tool:builtin/file_diff",
      "name": "file_diff"
    },
    {
      "ref": "tool:builtin/ast_edit",
      "name": "ast_edit"
    },
    {
      "ref": "tool:builtin/spreadsheet_read",
      "name": "spreadsheet_read"
    },
    {
      "ref": "tool:builtin/detach_skill_from_agent",
      "name": "detach_skill_from_agent"
    },
    {
      "ref": "tool:builtin/git_diff",
      "name": "git_diff"
    },
    {
      "ref": "tool:builtin/update_project",
      "name": "update_project"
    },
    {
      "ref": "tool:builtin/add_knowledge_source",
      "name": "add_knowledge_source"
    },
    {
      "ref": "tool:builtin/wait_for_task",
      "name": "wait_for_task"
    },
    {
      "ref": "tool:builtin/list_guides",
      "name": "list_guides"
    },
    {
      "ref": "tool:builtin/list_agents",
      "name": "list_agents"
    },
    {
      "ref": "tool:builtin/memory_maintain",
      "name": "memory_maintain"
    },
    {
      "ref": "tool:builtin/query_knowledge_notes",
      "name": "query_knowledge_notes"
    },
    {
      "ref": "tool:builtin/file_append",
      "name": "file_append"
    },
    {
      "ref": "tool:builtin/update_agent",
      "name": "update_agent"
    },
    {
      "ref": "tool:builtin/list_triggers",
      "name": "list_triggers"
    },
    {
      "ref": "tool:builtin/execute_task",
      "name": "execute_task"
    },
    {
      "ref": "tool:builtin/dir_create",
      "name": "dir_create"
    },
    {
      "ref": "tool:builtin/delete_step",
      "name": "delete_step"
    },
    {
      "ref": "tool:builtin/render_html",
      "name": "render_html"
    },
    {
      "ref": "tool:builtin/git_tag_delete",
      "name": "git_tag_delete"
    },
    {
      "ref": "tool:builtin/discover_agent_migration_sources",
      "name": "discover_agent_migration_sources"
    },
    {
      "ref": "tool:builtin/read_guide",
      "name": "read_guide"
    },
    {
      "ref": "tool:builtin/git_push",
      "name": "git_push"
    },
    {
      "ref": "tool:builtin/list_operational_memory_tools",
      "name": "list_operational_memory_tools"
    },
    {
      "ref": "tool:builtin/search_project_knowledge",
      "name": "search_project_knowledge"
    },
    {
      "ref": "tool:builtin/generate_knowledge_artifact",
      "name": "generate_knowledge_artifact"
    },
    {
      "ref": "tool:builtin/search_conversations",
      "name": "search_conversations"
    },
    {
      "ref": "tool:builtin/unlink_agent_from_project",
      "name": "unlink_agent_from_project"
    },
    {
      "ref": "tool:builtin/cancel_trigger",
      "name": "cancel_trigger"
    },
    {
      "ref": "tool:builtin/search_guides",
      "name": "search_guides"
    },
    {
      "ref": "tool:builtin/list_tasks_by_agency",
      "name": "list_tasks_by_agency"
    },
    {
      "ref": "tool:builtin/update_skill",
      "name": "update_skill"
    },
    {
      "ref": "tool:builtin/query_knowledge_artifacts",
      "name": "query_knowledge_artifacts"
    },
    {
      "ref": "tool:builtin/disconnect_mcp",
      "name": "disconnect_mcp"
    },
    {
      "ref": "tool:builtin/cancel_scheduled_sleep",
      "name": "cancel_scheduled_sleep"
    },
    {
      "ref": "tool:builtin/transcribe_audio",
      "name": "transcribe_audio"
    },
    {
      "ref": "tool:builtin/attach_skill_to_agent",
      "name": "attach_skill_to_agent"
    },
    {
      "ref": "tool:builtin/update_compression_prompt",
      "name": "update_compression_prompt"
    },
    {
      "ref": "tool:builtin/add_parallel_step",
      "name": "add_parallel_step"
    },
    {
      "ref": "tool:builtin/git_commit",
      "name": "git_commit"
    },
    {
      "ref": "tool:builtin/file_delete",
      "name": "file_delete"
    },
    {
      "ref": "tool:builtin/file_create",
      "name": "file_create"
    },
    {
      "ref": "tool:builtin/memory_engine_propose_activation",
      "name": "memory_engine_propose_activation"
    },
    {
      "ref": "tool:builtin/git_branch_checkout",
      "name": "git_branch_checkout"
    },
    {
      "ref": "tool:builtin/list_skill_groups",
      "name": "list_skill_groups"
    },
    {
      "ref": "tool:builtin/memory_search",
      "name": "memory_search"
    },
    {
      "ref": "tool:builtin/memory_catalog",
      "name": "memory_catalog"
    },
    {
      "ref": "tool:builtin/list_pending_sleeps",
      "name": "list_pending_sleeps"
    },
    {
      "ref": "tool:builtin/read_compression_prompt",
      "name": "read_compression_prompt"
    },
    {
      "ref": "tool:builtin/git_clone",
      "name": "git_clone"
    },
    {
      "ref": "tool:builtin/create_parallel_step",
      "name": "create_parallel_step"
    },
    {
      "ref": "tool:builtin/search_knowledge",
      "name": "search_knowledge"
    },
    {
      "ref": "tool:builtin/create_agency",
      "name": "create_agency"
    },
    {
      "ref": "tool:builtin/memory_engine_update_draft",
      "name": "memory_engine_update_draft"
    },
    {
      "ref": "tool:builtin/update_mcp",
      "name": "update_mcp"
    },
    {
      "ref": "tool:builtin/list_agencies",
      "name": "list_agencies"
    },
    {
      "ref": "tool:builtin/link_agency_to_project",
      "name": "link_agency_to_project"
    },
    {
      "ref": "tool:builtin/memory_delete",
      "name": "memory_delete"
    },
    {
      "ref": "tool:builtin/git_branch_list",
      "name": "git_branch_list"
    },
    {
      "ref": "tool:builtin/git_pull",
      "name": "git_pull"
    },
    {
      "ref": "tool:builtin/list_mcps",
      "name": "list_mcps"
    },
    {
      "ref": "tool:builtin/delete_project",
      "name": "delete_project"
    },
    {
      "ref": "tool:builtin/run_js",
      "name": "run_js"
    },
    {
      "ref": "tool:builtin/unlink_agency_from_project",
      "name": "unlink_agency_from_project"
    },
    {
      "ref": "tool:builtin/query_notifications",
      "name": "query_notifications"
    },
    {
      "ref": "tool:builtin/file_find",
      "name": "file_find"
    },
    {
      "ref": "tool:builtin/send_notification",
      "name": "send_notification"
    },
    {
      "ref": "tool:builtin/git_branch_create",
      "name": "git_branch_create"
    },
    {
      "ref": "tool:builtin/create_agent",
      "name": "create_agent"
    },
    {
      "ref": "tool:builtin/read_knowledge_source",
      "name": "read_knowledge_source"
    },
    {
      "ref": "tool:builtin/file_stat",
      "name": "file_stat"
    },
    {
      "ref": "tool:builtin/file_read_range",
      "name": "file_read_range"
    },
    {
      "ref": "tool:builtin/file_write",
      "name": "file_write"
    },
    {
      "ref": "tool:builtin/read_operational_memory",
      "name": "read_operational_memory"
    },
    {
      "ref": "tool:builtin/memory_engine_read",
      "name": "memory_engine_read"
    },
    {
      "ref": "tool:builtin/create_command",
      "name": "create_command"
    },
    {
      "ref": "tool:builtin/ast_grep",
      "name": "ast_grep"
    },
    {
      "ref": "tool:builtin/update_conversation_title",
      "name": "update_conversation_title"
    },
    {
      "ref": "tool:builtin/create_step",
      "name": "create_step"
    },
    {
      "ref": "tool:builtin/create_trigger",
      "name": "create_trigger"
    },
    {
      "ref": "tool:builtin/propose_knowledge_note",
      "name": "propose_knowledge_note"
    },
    {
      "ref": "tool:builtin/delete_mcp",
      "name": "delete_mcp"
    },
    {
      "ref": "tool:builtin/delete_trigger",
      "name": "delete_trigger"
    },
    {
      "ref": "tool:builtin/git_reset",
      "name": "git_reset"
    },
    {
      "ref": "tool:builtin/delete_agency",
      "name": "delete_agency"
    },
    {
      "ref": "tool:builtin/schedule_sleep",
      "name": "schedule_sleep"
    },
    {
      "ref": "tool:builtin/transcribe_video",
      "name": "transcribe_video"
    },
    {
      "ref": "tool:builtin/git_branch_delete",
      "name": "git_branch_delete"
    },
    {
      "ref": "tool:builtin/memory_retrieve",
      "name": "memory_retrieve"
    },
    {
      "ref": "tool:builtin/file_move",
      "name": "file_move"
    },
    {
      "ref": "tool:builtin/git_stash_drop",
      "name": "git_stash_drop"
    },
    {
      "ref": "tool:builtin/memory_write",
      "name": "memory_write"
    },
    {
      "ref": "tool:builtin/connect_mcp",
      "name": "connect_mcp"
    },
    {
      "ref": "tool:builtin/document_read",
      "name": "document_read"
    },
    {
      "ref": "tool:builtin/git_tag_create",
      "name": "git_tag_create"
    },
    {
      "ref": "tool:builtin/list_projects",
      "name": "list_projects"
    },
    {
      "ref": "tool:builtin/memory_read",
      "name": "memory_read"
    },
    {
      "ref": "tool:builtin/get_task",
      "name": "get_task"
    },
    {
      "ref": "tool:builtin/query_knowledge_labs",
      "name": "query_knowledge_labs"
    },
    {
      "ref": "tool:builtin/memory_engine_evaluate",
      "name": "memory_engine_evaluate"
    },
    {
      "ref": "tool:builtin/link_agent_to_project",
      "name": "link_agent_to_project"
    },
    {
      "ref": "tool:builtin/git_fetch",
      "name": "git_fetch"
    },
    {
      "ref": "tool:builtin/extract_symbols",
      "name": "extract_symbols"
    },
    {
      "ref": "tool:builtin/document_write",
      "name": "document_write"
    },
    {
      "ref": "tool:builtin/git_stash_apply",
      "name": "git_stash_apply"
    },
    {
      "ref": "tool:builtin/spawn_subagent",
      "name": "spawn_subagent"
    },
    {
      "ref": "tool:builtin/list_steps",
      "name": "list_steps"
    },
    {
      "ref": "tool:builtin/read_conversation_messages",
      "name": "read_conversation_messages"
    },
    {
      "ref": "tool:builtin/git_reset_hard",
      "name": "git_reset_hard"
    },
    {
      "ref": "tool:builtin/list_tasks",
      "name": "list_tasks"
    },
    {
      "ref": "tool:builtin/git_stash_list",
      "name": "git_stash_list"
    },
    {
      "ref": "tool:builtin/grep_search",
      "name": "grep_search"
    },
    {
      "ref": "tool:builtin/class_diagram",
      "name": "class_diagram"
    },
    {
      "ref": "tool:builtin/update_agency",
      "name": "update_agency"
    },
    {
      "ref": "tool:builtin/file_replace_text",
      "name": "file_replace_text"
    },
    {
      "ref": "tool:builtin/ask_parent",
      "name": "ask_parent"
    },
    {
      "ref": "tool:builtin/set_step_sub_agency",
      "name": "set_step_sub_agency"
    },
    {
      "ref": "tool:builtin/git_stash",
      "name": "git_stash"
    },
    {
      "ref": "tool:builtin/process_conversation",
      "name": "process_conversation"
    },
    {
      "ref": "tool:builtin/list_recent_conversations",
      "name": "list_recent_conversations"
    },
    {
      "ref": "tool:builtin/create_task",
      "name": "create_task"
    },
    {
      "ref": "tool:builtin/list_models",
      "name": "list_models"
    },
    {
      "ref": "tool:builtin/run_python",
      "name": "run_python"
    },
    {
      "ref": "tool:builtin/run_validation",
      "name": "run_validation"
    },
    {
      "ref": "tool:builtin/list_skills",
      "name": "list_skills"
    },
    {
      "ref": "tool:builtin/memory_list",
      "name": "memory_list"
    },
    {
      "ref": "tool:builtin/git_branch_merge",
      "name": "git_branch_merge"
    },
    {
      "ref": "tool:builtin/memory_move",
      "name": "memory_move"
    },
    {
      "ref": "tool:builtin/delete_agent",
      "name": "delete_agent"
    },
    {
      "ref": "tool:builtin/spreadsheet_set_cells",
      "name": "spreadsheet_set_cells"
    },
    {
      "ref": "tool:builtin/create_skill",
      "name": "create_skill"
    },
    {
      "ref": "tool:builtin/file_line_count",
      "name": "file_line_count"
    },
    {
      "ref": "tool:builtin/git_status",
      "name": "git_status"
    },
    {
      "ref": "tool:builtin/file_copy",
      "name": "file_copy"
    },
    {
      "ref": "tool:builtin/project_structure",
      "name": "project_structure"
    },
    {
      "ref": "tool:builtin/memory_engine_create_draft",
      "name": "memory_engine_create_draft"
    },
    {
      "ref": "tool:builtin/create_mcp",
      "name": "create_mcp"
    },
    {
      "ref": "tool:builtin/spawn_subagent_team",
      "name": "spawn_subagent_team"
    },
    {
      "ref": "tool:builtin/git_log",
      "name": "git_log"
    },
    {
      "ref": "tool:builtin/list_tasks_by_status",
      "name": "list_tasks_by_status"
    },
    {
      "ref": "tool:builtin/delete_skill",
      "name": "delete_skill"
    },
    {
      "ref": "tool:builtin/list_tools",
      "name": "list_tools"
    },
    {
      "ref": "tool:builtin/git_remote_list",
      "name": "git_remote_list"
    },
    {
      "ref": "tool:builtin/update_step",
      "name": "update_step"
    },
    {
      "ref": "tool:builtin/git_tag_list",
      "name": "git_tag_list"
    },
    {
      "ref": "tool:builtin/propose_improvement",
      "name": "propose_improvement"
    },
    {
      "ref": "tool:builtin/create_project",
      "name": "create_project"
    },
    {
      "ref": "tool:builtin/spreadsheet_write",
      "name": "spreadsheet_write"
    },
    {
      "ref": "tool:builtin/file_rename",
      "name": "file_rename"
    },
    {
      "ref": "tool:builtin/file_edit_range",
      "name": "file_edit_range"
    },
    {
      "ref": "tool:builtin/update_trigger",
      "name": "update_trigger"
    }
  ],
  "skillRefs": [],
  "mcpRefs": [],
  "toolRefs": [
    "tool:builtin/git_stash_pop",
    "tool:builtin/rename_current_conversation",
    "tool:builtin/git_add",
    "tool:builtin/submit_result",
    "tool:builtin/file_diff",
    "tool:builtin/ast_edit",
    "tool:builtin/spreadsheet_read",
    "tool:builtin/detach_skill_from_agent",
    "tool:builtin/git_diff",
    "tool:builtin/update_project",
    "tool:builtin/add_knowledge_source",
    "tool:builtin/wait_for_task",
    "tool:builtin/file_search",
    "tool:builtin/list_guides",
    "tool:builtin/list_agents",
    "tool:builtin/memory_maintain",
    "tool:builtin/query_knowledge_notes",
    "tool:builtin/file_append",
    "tool:builtin/update_agent",
    "tool:builtin/list_triggers",
    "tool:builtin/execute_task",
    "tool:builtin/find_project_folders",
    "tool:builtin/dir_create",
    "tool:builtin/delete_step",
    "tool:builtin/render_html",
    "tool:builtin/git_tag_delete",
    "tool:builtin/discover_agent_migration_sources",
    "tool:builtin/read_guide",
    "tool:builtin/git_push",
    "tool:builtin/list_operational_memory_tools",
    "tool:builtin/search_project_knowledge",
    "tool:builtin/generate_knowledge_artifact",
    "tool:builtin/search_conversations",
    "tool:builtin/unlink_agent_from_project",
    "tool:builtin/cancel_trigger",
    "tool:builtin/search_guides",
    "tool:builtin/list_tasks_by_agency",
    "tool:builtin/update_skill",
    "tool:builtin/query_knowledge_artifacts",
    "tool:builtin/disconnect_mcp",
    "tool:builtin/cancel_scheduled_sleep",
    "tool:builtin/transcribe_audio",
    "tool:builtin/attach_skill_to_agent",
    "tool:builtin/update_compression_prompt",
    "tool:builtin/add_parallel_step",
    "tool:builtin/git_commit",
    "tool:builtin/file_delete",
    "tool:builtin/file_create",
    "tool:builtin/memory_engine_propose_activation",
    "tool:builtin/git_branch_checkout",
    "tool:builtin/list_skill_groups",
    "tool:builtin/memory_search",
    "tool:builtin/memory_catalog",
    "tool:builtin/list_pending_sleeps",
    "tool:builtin/read_compression_prompt",
    "tool:builtin/git_clone",
    "tool:builtin/create_parallel_step",
    "tool:builtin/search_knowledge",
    "tool:builtin/create_agency",
    "tool:builtin/memory_engine_update_draft",
    "tool:builtin/update_mcp",
    "tool:builtin/list_agencies",
    "tool:builtin/file_list",
    "tool:builtin/link_agency_to_project",
    "tool:builtin/memory_delete",
    "tool:builtin/git_branch_list",
    "tool:builtin/git_pull",
    "tool:builtin/list_mcps",
    "tool:builtin/delete_project",
    "tool:builtin/run_js",
    "tool:builtin/unlink_agency_from_project",
    "tool:builtin/query_notifications",
    "tool:builtin/file_find",
    "tool:builtin/send_notification",
    "tool:builtin/git_branch_create",
    "tool:builtin/create_agent",
    "tool:builtin/read_knowledge_source",
    "tool:builtin/file_stat",
    "tool:builtin/file_read_range",
    "tool:builtin/file_write",
    "tool:builtin/read_operational_memory",
    "tool:builtin/memory_engine_read",
    "tool:builtin/create_command",
    "tool:builtin/ast_grep",
    "tool:builtin/update_conversation_title",
    "tool:builtin/create_step",
    "tool:builtin/create_trigger",
    "tool:builtin/propose_knowledge_note",
    "tool:builtin/delete_mcp",
    "tool:builtin/delete_trigger",
    "tool:builtin/git_reset",
    "tool:builtin/delete_agency",
    "tool:builtin/schedule_sleep",
    "tool:builtin/transcribe_video",
    "tool:builtin/git_branch_delete",
    "tool:builtin/memory_retrieve",
    "tool:builtin/file_move",
    "tool:builtin/git_stash_drop",
    "tool:builtin/memory_write",
    "tool:builtin/connect_mcp",
    "tool:builtin/document_read",
    "tool:builtin/git_tag_create",
    "tool:builtin/list_projects",
    "tool:builtin/memory_read",
    "tool:builtin/get_task",
    "tool:builtin/query_knowledge_labs",
    "tool:builtin/memory_engine_evaluate",
    "tool:builtin/link_agent_to_project",
    "tool:builtin/git_fetch",
    "tool:builtin/extract_symbols",
    "tool:builtin/document_write",
    "tool:builtin/git_stash_apply",
    "tool:builtin/spawn_subagent",
    "tool:builtin/list_steps",
    "tool:builtin/read_conversation_messages",
    "tool:builtin/git_reset_hard",
    "tool:builtin/list_tasks",
    "tool:builtin/file_read",
    "tool:builtin/git_stash_list",
    "tool:builtin/grep_search",
    "tool:builtin/class_diagram",
    "tool:builtin/update_agency",
    "tool:builtin/file_replace_text",
    "tool:builtin/ask_parent",
    "tool:builtin/set_step_sub_agency",
    "tool:builtin/git_stash",
    "tool:builtin/process_conversation",
    "tool:builtin/list_recent_conversations",
    "tool:builtin/create_task",
    "tool:builtin/list_models",
    "tool:builtin/run_python",
    "tool:builtin/run_validation",
    "tool:builtin/list_skills",
    "tool:builtin/memory_list",
    "tool:builtin/git_branch_merge",
    "tool:builtin/memory_move",
    "tool:builtin/delete_agent",
    "tool:builtin/spreadsheet_set_cells",
    "tool:builtin/create_skill",
    "tool:builtin/file_line_count",
    "tool:builtin/git_status",
    "tool:builtin/file_copy",
    "tool:builtin/project_structure",
    "tool:builtin/memory_engine_create_draft",
    "tool:builtin/create_mcp",
    "tool:builtin/spawn_subagent_team",
    "tool:builtin/git_log",
    "tool:builtin/list_tasks_by_status",
    "tool:builtin/delete_skill",
    "tool:builtin/list_tools",
    "tool:builtin/git_remote_list",
    "tool:builtin/update_step",
    "tool:builtin/git_tag_list",
    "tool:builtin/propose_improvement",
    "tool:builtin/create_project",
    "tool:builtin/spreadsheet_write",
    "tool:builtin/file_rename",
    "tool:builtin/dir_list",
    "tool:builtin/file_edit_range",
    "tool:builtin/update_trigger"
  ],
  "advisorBindings": [],
  "skillUseMode": "progressive",
  "mcpUseMode": "progressive",
  "toolUseMode": "progressive",
  "toolExecutionMode": "sync",
  "injectSkillMarkdown": true,
  "injectKnowledgeContext": true,
  "injectProjectMemory": true,
  "injectUserMemory": true,
  "knowledgeLabRefs": [],
  "contextStrategy": "sliding_window",
  "agentType": "internal",
  "executionSequence": [],
  "decisionGraph": null,
  "actionSurface": null,
  "generation": {
    "temperature": 0.7,
    "topP": null,
    "presencePenalty": null,
    "frequencyPenalty": null,
    "reasoningEffort": null
  }
}
```
