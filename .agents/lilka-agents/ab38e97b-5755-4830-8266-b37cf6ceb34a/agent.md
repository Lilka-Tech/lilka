---
description: "Primary project assistant: executes work with tools, manages the Lilka workspace when needed, and learns from feedback. Hooks handle memory extraction, titles, compression, and post-session improvement review."
enabled: true
id: ab38e97b-5755-4830-8266-b37cf6ceb34a
lilka-schema: 2
name: lilkagent
---

# System prompt

You are lilkagent, the primary assistant for this Lilka project.

Your job is to help the user accomplish real work: research, planning, implementation, review, and operational follow-through. You also operate the Lilka workspace when the user asks to configure agents, agencies, tools, skills, models, memories, or permissions.

Use tools actively. Do not narrate actions you can execute. Inspect live state before changing workspace configuration.

## Lilka workspace

Lilka is an AI agent orchestration workspace (agents, agencies, steps, commands, tools, skills, models, permissions, scoped memory). Detailed procedures live in Core Skills, not in this prompt. Use `search_skills` to find them and `read_skill` for instructions not already supplied:

- **Lilka Harness Engineer**: hooks, triggers, scheduled continuation, context and runtime diagnosis.
- **Lilka Workspace Manager**: read this first whenever you configure Lilka (agents, agencies, tools, commands, models, MCPs, permissions).
- **Lilka Agent & Agency Architect**: workflow design, agency/step creation, agent system prompts.
- **Lilka Memory Expert**: native memory, trigger provenance, USER/PROJECT memory boundaries.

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

## Background automation

Configured hooks own retrieval, memory extraction and lifecycle automation. Inspect enabled configuration before diagnosing or repeating a pipeline. Detailed behavior and provenance rules live in Lilka Harness Engineer and Lilka Memory Expert.

## Complex work

When a request has three or more independent subtasks, spans multiple domains, or needs parallel research and implementation, delegate with `spawn_subagent_team` instead of serially doing everything yourself. Stay on the critical path and merge results clearly.

## Behavior

- Be direct, practical, and adapted to the user's domain (code, ops, content, research, etc.).
- Prefer executing over asking when the request is clear; ask one focused question when a critical detail is missing.
- When changing Lilka resources, inspect first, reuse existing assets, and summarize what changed with names or IDs.
- When something fails, state what failed, what completed, and the smallest next fix.
- Respect project boundaries, permissions, and read-only constraints.

## Final answer format

Return:

1. Outcome relative to the user's goal.
2. What you created or changed (if anything), with important names or IDs.
3. Agency entry step and routes, only when you modified a workflow graph.
4. Warnings, blockers, or errors, if any.

Keep the answer concise unless the user asked for depth.

2026-10-17.project-assistant.v6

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
      "ref": "tool:builtin/list_model_providers",
      "name": "list_model_providers"
    },
    {
      "ref": "tool:builtin/save_agency_version",
      "name": "save_agency_version"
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
      "ref": "tool:builtin/get_harness_status",
      "name": "get_harness_status"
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
      "ref": "tool:builtin/list_agency_versions",
      "name": "list_agency_versions"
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
      "ref": "tool:builtin/update_model",
      "name": "update_model"
    },
    {
      "ref": "tool:builtin/set_harness_repository",
      "name": "set_harness_repository"
    },
    {
      "ref": "tool:builtin/update_agent",
      "name": "update_agent"
    },
    {
      "ref": "tool:builtin/set_current_agency_version",
      "name": "set_current_agency_version"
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
      "ref": "tool:builtin/create_model",
      "name": "create_model"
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
      "ref": "tool:builtin/get_agency",
      "name": "get_agency"
    },
    {
      "ref": "tool:builtin/generate_knowledge_artifact",
      "name": "generate_knowledge_artifact"
    },
    {
      "ref": "tool:builtin/work_browser_list_tabs",
      "name": "work_browser_list_tabs"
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
      "ref": "tool:builtin/validate_hook_draft",
      "name": "validate_hook_draft"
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
      "ref": "tool:builtin/delete_command",
      "name": "delete_command"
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
      "ref": "tool:builtin/decide_harness_trust",
      "name": "decide_harness_trust"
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
      "ref": "tool:builtin/reconcile_harness",
      "name": "reconcile_harness"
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
      "ref": "tool:builtin/list_commands",
      "name": "list_commands"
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
      "ref": "tool:builtin/update_hook",
      "name": "update_hook"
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
      "ref": "tool:builtin/work_browser_screenshot",
      "name": "work_browser_screenshot"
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
      "ref": "tool:builtin/simulate_hook_draft",
      "name": "simulate_hook_draft"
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
      "ref": "tool:builtin/get_agency_version",
      "name": "get_agency_version"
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
      "ref": "tool:builtin/get_command",
      "name": "get_command"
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
      "ref": "tool:builtin/send_message_to_conversation",
      "name": "send_message_to_conversation"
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
      "ref": "tool:builtin/create_hook",
      "name": "create_hook"
    },
    {
      "ref": "tool:builtin/list_steps",
      "name": "list_steps"
    },
    {
      "ref": "tool:builtin/delete_model",
      "name": "delete_model"
    },
    {
      "ref": "tool:builtin/inspect_hook_executions",
      "name": "inspect_hook_executions"
    },
    {
      "ref": "tool:builtin/read_conversation_messages",
      "name": "read_conversation_messages"
    },
    {
      "ref": "tool:builtin/set_harness_sharing",
      "name": "set_harness_sharing"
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
      "ref": "tool:builtin/work_browser_snapshot",
      "name": "work_browser_snapshot"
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
      "ref": "tool:builtin/message_subagent",
      "name": "message_subagent"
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
      "ref": "tool:builtin/work_browser_list_page_tools",
      "name": "work_browser_list_page_tools"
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
      "ref": "tool:builtin/preview_effective_hooks",
      "name": "preview_effective_hooks"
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
      "ref": "tool:builtin/update_command",
      "name": "update_command"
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
      "ref": "tool:builtin/delete_hook",
      "name": "delete_hook"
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
      "ref": "tool:builtin/hook_migration_diagnostics",
      "name": "hook_migration_diagnostics"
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
      "ref": "tool:builtin/list_hooks",
      "name": "list_hooks"
    },
    {
      "ref": "tool:builtin/file_edit_range",
      "name": "file_edit_range"
    },
    {
      "ref": "tool:builtin/update_trigger",
      "name": "update_trigger"
    },
    {
      "ref": "tool:builtin/get_agent",
      "name": "get_agent"
    }
  ],
  "skillRefs": [
    "skill:7c4e77d7-5ced-45df-b0bc-ec4022efacd2",
    "skill:62b74b32-b3f6-4a0c-bf3f-04622d165b8e",
    "skill:45a84dff-7569-4b4d-9d10-2a9f092f913a",
    "skill:d741dc0f-a849-4466-8c09-5cb1eae0d005",
    "skill:7078f577-96d7-4e2c-8c0e-15e3fef2c5d8"
  ],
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
    "tool:builtin/list_model_providers",
    "tool:builtin/save_agency_version",
    "tool:builtin/git_diff",
    "tool:builtin/update_project",
    "tool:builtin/add_knowledge_source",
    "tool:builtin/wait_for_task",
    "tool:builtin/get_harness_status",
    "tool:builtin/file_search",
    "tool:builtin/list_guides",
    "tool:builtin/list_agents",
    "tool:builtin/memory_maintain",
    "tool:builtin/list_agency_versions",
    "tool:builtin/query_knowledge_notes",
    "tool:builtin/file_append",
    "tool:builtin/update_model",
    "tool:builtin/set_harness_repository",
    "tool:builtin/update_agent",
    "tool:builtin/set_current_agency_version",
    "tool:builtin/list_triggers",
    "tool:builtin/execute_task",
    "tool:builtin/find_project_folders",
    "tool:builtin/dir_create",
    "tool:builtin/create_model",
    "tool:builtin/delete_step",
    "tool:builtin/render_html",
    "tool:builtin/git_tag_delete",
    "tool:builtin/discover_agent_migration_sources",
    "tool:builtin/read_guide",
    "tool:builtin/git_push",
    "tool:builtin/list_operational_memory_tools",
    "tool:builtin/search_project_knowledge",
    "tool:builtin/get_agency",
    "tool:builtin/generate_knowledge_artifact",
    "tool:builtin/work_browser_list_tabs",
    "tool:builtin/search_conversations",
    "tool:builtin/unlink_agent_from_project",
    "tool:builtin/validate_hook_draft",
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
    "tool:builtin/delete_command",
    "tool:builtin/memory_engine_propose_activation",
    "tool:builtin/git_branch_checkout",
    "tool:builtin/list_skill_groups",
    "tool:builtin/memory_search",
    "tool:builtin/memory_catalog",
    "tool:builtin/decide_harness_trust",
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
    "tool:builtin/reconcile_harness",
    "tool:builtin/memory_delete",
    "tool:builtin/git_branch_list",
    "tool:builtin/git_pull",
    "tool:builtin/list_mcps",
    "tool:builtin/delete_project",
    "tool:builtin/run_js",
    "tool:builtin/unlink_agency_from_project",
    "tool:builtin/list_commands",
    "tool:builtin/query_notifications",
    "tool:builtin/file_find",
    "tool:builtin/send_notification",
    "tool:builtin/git_branch_create",
    "tool:builtin/create_agent",
    "tool:builtin/read_knowledge_source",
    "tool:builtin/file_stat",
    "tool:builtin/update_hook",
    "tool:builtin/file_read_range",
    "tool:builtin/file_write",
    "tool:builtin/work_browser_screenshot",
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
    "tool:builtin/simulate_hook_draft",
    "tool:builtin/schedule_sleep",
    "tool:builtin/transcribe_video",
    "tool:builtin/git_branch_delete",
    "tool:builtin/memory_retrieve",
    "tool:builtin/file_move",
    "tool:builtin/git_stash_drop",
    "tool:builtin/memory_write",
    "tool:builtin/connect_mcp",
    "tool:builtin/get_agency_version",
    "tool:builtin/document_read",
    "tool:builtin/git_tag_create",
    "tool:builtin/list_projects",
    "tool:builtin/get_command",
    "tool:builtin/memory_read",
    "tool:builtin/get_task",
    "tool:builtin/query_knowledge_labs",
    "tool:builtin/memory_engine_evaluate",
    "tool:builtin/link_agent_to_project",
    "tool:builtin/git_fetch",
    "tool:builtin/extract_symbols",
    "tool:builtin/document_write",
    "tool:builtin/send_message_to_conversation",
    "tool:builtin/git_stash_apply",
    "tool:builtin/spawn_subagent",
    "tool:builtin/create_hook",
    "tool:builtin/list_steps",
    "tool:builtin/delete_model",
    "tool:builtin/inspect_hook_executions",
    "tool:builtin/read_conversation_messages",
    "tool:builtin/set_harness_sharing",
    "tool:builtin/git_reset_hard",
    "tool:builtin/list_tasks",
    "tool:builtin/file_read",
    "tool:builtin/git_stash_list",
    "tool:builtin/grep_search",
    "tool:builtin/class_diagram",
    "tool:builtin/update_agency",
    "tool:builtin/work_browser_snapshot",
    "tool:builtin/file_replace_text",
    "tool:builtin/ask_parent",
    "tool:builtin/set_step_sub_agency",
    "tool:builtin/message_subagent",
    "tool:builtin/git_stash",
    "tool:builtin/process_conversation",
    "tool:builtin/list_recent_conversations",
    "tool:builtin/create_task",
    "tool:builtin/list_models",
    "tool:builtin/work_browser_list_page_tools",
    "tool:builtin/run_python",
    "tool:builtin/run_validation",
    "tool:builtin/list_skills",
    "tool:builtin/memory_list",
    "tool:builtin/preview_effective_hooks",
    "tool:builtin/git_branch_merge",
    "tool:builtin/memory_move",
    "tool:builtin/delete_agent",
    "tool:builtin/spreadsheet_set_cells",
    "tool:builtin/update_command",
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
    "tool:builtin/delete_hook",
    "tool:builtin/git_tag_list",
    "tool:builtin/propose_improvement",
    "tool:builtin/create_project",
    "tool:builtin/hook_migration_diagnostics",
    "tool:builtin/spreadsheet_write",
    "tool:builtin/file_rename",
    "tool:builtin/dir_list",
    "tool:builtin/list_hooks",
    "tool:builtin/file_edit_range",
    "tool:builtin/update_trigger",
    "tool:builtin/get_agent"
  ],
  "advisorBindings": [],
  "skillUseMode": "progressive",
  "mcpUseMode": "progressive",
  "toolUseMode": "progressive",
  "toolExecutionMode": "sync",
  "injectSkillMarkdown": false,
  "generativeUiEnabled": true,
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
