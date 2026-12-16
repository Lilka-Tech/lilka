---
context:
  inject_skill_markdown: false
description: "Primary project assistant: executes work with tools, manages the Lilka workspace when needed, and learns from feedback. Hooks handle memory extraction, titles, compression, and post-session improvement review."
id: 76eed65b-fdf5-4460-b492-93a06213fbac
name: lilkagent
parameters:
  temperature: 0.7
tools:
  allow:
    - tool:builtin/file_append
    - tool:builtin/create_line
    - tool:builtin/schedule_sleep
    - tool:builtin/attach_skill_to_agent
    - tool:builtin/get_agent
    - tool:builtin/unlink_agent_from_project
    - tool:builtin/list_model_providers
    - tool:builtin/file_diff
    - tool:builtin/set_step_sub_agency
    - tool:builtin/file_read
    - tool:builtin/git_stash_apply
    - tool:builtin/file_delete
    - tool:builtin/memory_engine_evaluate
    - tool:builtin/update_model
    - tool:builtin/query_knowledge_notes
    - tool:builtin/memory_retrieve
    - tool:builtin/file_create
    - tool:builtin/class_diagram
    - tool:builtin/create_mcp
    - tool:builtin/read_operational_memory
    - tool:builtin/file_search
    - tool:builtin/list_acp_providers
    - tool:builtin/transcribe_video
    - tool:builtin/update_mcp
    - tool:builtin/list_pending_sleeps
    - tool:builtin/project_structure
    - tool:builtin/memory_delete
    - tool:builtin/file_rename
    - tool:builtin/file_replace_text
    - tool:builtin/cancel_trigger
    - tool:builtin/inspect_subagent_delivery
    - tool:builtin/list_hooks
    - tool:builtin/git_reset
    - tool:builtin/search_project_knowledge
    - tool:builtin/get_harness_status
    - tool:builtin/list_skill_groups
    - tool:builtin/delete_agent
    - tool:builtin/spawn_subagent
    - tool:builtin/run_validation
    - tool:builtin/hook_migration_diagnostics
    - tool:builtin/run_js
    - tool:builtin/git_tag_delete
    - tool:builtin/update_line
    - tool:builtin/git_stash
    - tool:builtin/update_acp_provider
    - tool:builtin/update_goal
    - tool:builtin/file_line_count
    - tool:builtin/list_recent_conversations
    - tool:builtin/list_lines
    - tool:builtin/update_hook
    - tool:builtin/webhook_admin
    - tool:builtin/list_steps
    - tool:builtin/read_compression_prompt
    - tool:builtin/memory_engine_create_draft
    - tool:builtin/execute
    - tool:builtin/dir_create
    - tool:builtin/query_knowledge_artifacts
    - tool:builtin/git_commit
    - tool:builtin/git_reset_hard
    - tool:builtin/add_parallel_step
    - tool:builtin/document_write
    - tool:builtin/list_tools
    - tool:builtin/file_move
    - tool:builtin/spreadsheet_write
    - tool:builtin/list_mcps
    - tool:builtin/memory_catalog
    - tool:builtin/disconnect_mcp
    - tool:builtin/ask_parent
    - tool:builtin/create_skill
    - tool:builtin/file_read_range
    - tool:builtin/manage_user_hooks
    - tool:builtin/get_line
    - tool:builtin/propose_knowledge_note
    - tool:builtin/spreadsheet_set_cells
    - tool:builtin/update_conversation_title
    - tool:builtin/ast_edit
    - tool:builtin/list_transcription_models
    - tool:builtin/delete_step
    - tool:builtin/post_task_comments
    - tool:builtin/file_stat
    - tool:builtin/message_subagent
    - tool:builtin/git_stash_list
    - tool:builtin/git_clone
    - tool:builtin/run_python
    - tool:builtin/propose_improvement
    - tool:builtin/extract_symbols
    - tool:builtin/search_knowledge
    - tool:builtin/git_stash_drop
    - tool:builtin/git_tag_create
    - tool:builtin/update_trigger
    - tool:builtin/list_skills
    - tool:builtin/get_command
    - tool:builtin/list_operational_memory_tools
    - tool:builtin/memory_list
    - tool:builtin/create_model
    - tool:builtin/spawn_subagent_team
    - tool:builtin/set_harness_repository
    - tool:builtin/unlink_line_from_project
    - tool:builtin/validate_hook_draft
    - tool:builtin/file_write
    - tool:builtin/get_task
    - tool:builtin/create_hook
    - tool:builtin/create_agent
    - tool:builtin/simulate_hook_draft
    - tool:builtin/generate_knowledge_artifact
    - tool:builtin/cancel_scheduled_sleep
    - tool:builtin/web_search
    - tool:builtin/memory_maintain
    - tool:builtin/create_step
    - tool:builtin/git_add
    - tool:builtin/transcribe_audio
    - tool:builtin/set_harness_sharing
    - tool:builtin/git_diff
    - tool:builtin/create_parallel_step
    - tool:builtin/detach_skill_from_agent
    - tool:builtin/memory_read
    - tool:builtin/update_project
    - tool:builtin/spreadsheet_read
    - tool:builtin/git_tag_list
    - tool:builtin/file_copy
    - tool:builtin/wait_for_task
    - tool:builtin/git_status
    - tool:builtin/git_branch_checkout
    - tool:builtin/link_line_to_project
    - tool:builtin/read_knowledge_source
    - tool:builtin/git_pull
    - tool:builtin/list_agents
    - tool:builtin/update_step
    - tool:builtin/inspect_hook_executions
    - tool:builtin/get_goal
    - tool:builtin/grep_search
    - tool:builtin/memory_write
    - tool:builtin/file_edit_range
    - tool:builtin/update_command
    - tool:builtin/process_conversation
    - tool:builtin/submit_result
    - tool:builtin/update_agent
    - tool:builtin/memory_engine_read
    - tool:builtin/request_user_config
    - tool:builtin/list_tasks_by_line
    - tool:builtin/delete_command
    - tool:builtin/memory_engine_propose_activation
    - tool:builtin/dir_list
    - tool:builtin/configure_chronicle_runtime
    - tool:builtin/list_commands
    - tool:builtin/delete_mcp
    - tool:builtin/delete_project
    - tool:builtin/memory_search
    - tool:builtin/list_projects
    - tool:builtin/delete_model
    - tool:builtin/create_task
    - tool:builtin/search_conversations
    - tool:builtin/list_triggers
    - tool:builtin/add_knowledge_source
    - tool:builtin/link_agent_to_project
    - tool:builtin/ast_grep
    - tool:builtin/send_message_to_conversation
    - tool:builtin/query_notifications
    - tool:builtin/delete_trigger
    - tool:builtin/create_project
    - tool:builtin/list_task_comments
    - tool:builtin/git_log
    - tool:builtin/git_branch_merge
    - tool:builtin/delegate_to_project
    - tool:builtin/update_compression_prompt
    - tool:builtin/memory_engine_update_draft
    - tool:builtin/create_command
    - tool:builtin/delete_hook
    - tool:builtin/git_branch_delete
    - tool:builtin/reconcile_harness
    - tool:builtin/query_knowledge_labs
    - tool:builtin/delete_skill
    - tool:builtin/list_tasks_by_status
    - tool:builtin/git_fetch
    - tool:builtin/git_remote_list
    - tool:builtin/memory_move
    - tool:builtin/file_list
    - tool:builtin/read_conversation_messages
    - tool:builtin/list_models
    - tool:builtin/web_fetch
    - tool:builtin/managed_secret_admin
    - tool:builtin/create_trigger
    - tool:builtin/git_push
    - tool:builtin/send_notification
    - tool:builtin/cloud_admin
    - tool:builtin/find_project_folders
    - tool:builtin/preview_effective_hooks
    - tool:builtin/rename_current_conversation
    - tool:builtin/clone_local_project
    - tool:builtin/delete_line
    - tool:builtin/git_stash_pop
    - tool:builtin/list_tasks
    - tool:builtin/document_read
    - tool:builtin/git_branch_create
    - tool:builtin/connect_mcp
    - tool:builtin/git_branch_list
    - tool:builtin/render_html
    - tool:builtin/file_find
    - tool:builtin/update_skill
  builtin_dependencies:
    - name: file_append
      ref: tool:builtin/file_append
    - name: create_line
      ref: tool:builtin/create_line
    - name: schedule_sleep
      ref: tool:builtin/schedule_sleep
    - name: attach_skill_to_agent
      ref: tool:builtin/attach_skill_to_agent
    - name: get_agent
      ref: tool:builtin/get_agent
    - name: unlink_agent_from_project
      ref: tool:builtin/unlink_agent_from_project
    - name: list_model_providers
      ref: tool:builtin/list_model_providers
    - name: file_diff
      ref: tool:builtin/file_diff
    - name: set_step_sub_agency
      ref: tool:builtin/set_step_sub_agency
    - name: file_read
      ref: tool:builtin/file_read
    - name: git_stash_apply
      ref: tool:builtin/git_stash_apply
    - name: file_delete
      ref: tool:builtin/file_delete
    - name: memory_engine_evaluate
      ref: tool:builtin/memory_engine_evaluate
    - name: update_model
      ref: tool:builtin/update_model
    - name: query_knowledge_notes
      ref: tool:builtin/query_knowledge_notes
    - name: memory_retrieve
      ref: tool:builtin/memory_retrieve
    - name: file_create
      ref: tool:builtin/file_create
    - name: class_diagram
      ref: tool:builtin/class_diagram
    - name: create_mcp
      ref: tool:builtin/create_mcp
    - name: read_operational_memory
      ref: tool:builtin/read_operational_memory
    - name: file_search
      ref: tool:builtin/file_search
    - name: list_acp_providers
      ref: tool:builtin/list_acp_providers
    - name: transcribe_video
      ref: tool:builtin/transcribe_video
    - name: update_mcp
      ref: tool:builtin/update_mcp
    - name: list_pending_sleeps
      ref: tool:builtin/list_pending_sleeps
    - name: project_structure
      ref: tool:builtin/project_structure
    - name: memory_delete
      ref: tool:builtin/memory_delete
    - name: file_rename
      ref: tool:builtin/file_rename
    - name: file_replace_text
      ref: tool:builtin/file_replace_text
    - name: cancel_trigger
      ref: tool:builtin/cancel_trigger
    - name: inspect_subagent_delivery
      ref: tool:builtin/inspect_subagent_delivery
    - name: list_hooks
      ref: tool:builtin/list_hooks
    - name: git_reset
      ref: tool:builtin/git_reset
    - name: search_project_knowledge
      ref: tool:builtin/search_project_knowledge
    - name: get_harness_status
      ref: tool:builtin/get_harness_status
    - name: list_skill_groups
      ref: tool:builtin/list_skill_groups
    - name: delete_agent
      ref: tool:builtin/delete_agent
    - name: spawn_subagent
      ref: tool:builtin/spawn_subagent
    - name: run_validation
      ref: tool:builtin/run_validation
    - name: hook_migration_diagnostics
      ref: tool:builtin/hook_migration_diagnostics
    - name: run_js
      ref: tool:builtin/run_js
    - name: git_tag_delete
      ref: tool:builtin/git_tag_delete
    - name: update_line
      ref: tool:builtin/update_line
    - name: git_stash
      ref: tool:builtin/git_stash
    - name: update_acp_provider
      ref: tool:builtin/update_acp_provider
    - name: update_goal
      ref: tool:builtin/update_goal
    - name: file_line_count
      ref: tool:builtin/file_line_count
    - name: list_recent_conversations
      ref: tool:builtin/list_recent_conversations
    - name: list_lines
      ref: tool:builtin/list_lines
    - name: update_hook
      ref: tool:builtin/update_hook
    - name: webhook_admin
      ref: tool:builtin/webhook_admin
    - name: list_steps
      ref: tool:builtin/list_steps
    - name: read_compression_prompt
      ref: tool:builtin/read_compression_prompt
    - name: memory_engine_create_draft
      ref: tool:builtin/memory_engine_create_draft
    - name: execute
      ref: tool:builtin/execute
    - name: dir_create
      ref: tool:builtin/dir_create
    - name: query_knowledge_artifacts
      ref: tool:builtin/query_knowledge_artifacts
    - name: git_commit
      ref: tool:builtin/git_commit
    - name: git_reset_hard
      ref: tool:builtin/git_reset_hard
    - name: add_parallel_step
      ref: tool:builtin/add_parallel_step
    - name: document_write
      ref: tool:builtin/document_write
    - name: list_tools
      ref: tool:builtin/list_tools
    - name: file_move
      ref: tool:builtin/file_move
    - name: spreadsheet_write
      ref: tool:builtin/spreadsheet_write
    - name: list_mcps
      ref: tool:builtin/list_mcps
    - name: memory_catalog
      ref: tool:builtin/memory_catalog
    - name: disconnect_mcp
      ref: tool:builtin/disconnect_mcp
    - name: ask_parent
      ref: tool:builtin/ask_parent
    - name: create_skill
      ref: tool:builtin/create_skill
    - name: file_read_range
      ref: tool:builtin/file_read_range
    - name: manage_user_hooks
      ref: tool:builtin/manage_user_hooks
    - name: get_line
      ref: tool:builtin/get_line
    - name: propose_knowledge_note
      ref: tool:builtin/propose_knowledge_note
    - name: spreadsheet_set_cells
      ref: tool:builtin/spreadsheet_set_cells
    - name: update_conversation_title
      ref: tool:builtin/update_conversation_title
    - name: ast_edit
      ref: tool:builtin/ast_edit
    - name: list_transcription_models
      ref: tool:builtin/list_transcription_models
    - name: delete_step
      ref: tool:builtin/delete_step
    - name: post_task_comments
      ref: tool:builtin/post_task_comments
    - name: file_stat
      ref: tool:builtin/file_stat
    - name: message_subagent
      ref: tool:builtin/message_subagent
    - name: git_stash_list
      ref: tool:builtin/git_stash_list
    - name: git_clone
      ref: tool:builtin/git_clone
    - name: run_python
      ref: tool:builtin/run_python
    - name: propose_improvement
      ref: tool:builtin/propose_improvement
    - name: extract_symbols
      ref: tool:builtin/extract_symbols
    - name: search_knowledge
      ref: tool:builtin/search_knowledge
    - name: git_stash_drop
      ref: tool:builtin/git_stash_drop
    - name: git_tag_create
      ref: tool:builtin/git_tag_create
    - name: update_trigger
      ref: tool:builtin/update_trigger
    - name: list_skills
      ref: tool:builtin/list_skills
    - name: get_command
      ref: tool:builtin/get_command
    - name: list_operational_memory_tools
      ref: tool:builtin/list_operational_memory_tools
    - name: memory_list
      ref: tool:builtin/memory_list
    - name: create_model
      ref: tool:builtin/create_model
    - name: spawn_subagent_team
      ref: tool:builtin/spawn_subagent_team
    - name: set_harness_repository
      ref: tool:builtin/set_harness_repository
    - name: unlink_line_from_project
      ref: tool:builtin/unlink_line_from_project
    - name: validate_hook_draft
      ref: tool:builtin/validate_hook_draft
    - name: file_write
      ref: tool:builtin/file_write
    - name: get_task
      ref: tool:builtin/get_task
    - name: create_hook
      ref: tool:builtin/create_hook
    - name: create_agent
      ref: tool:builtin/create_agent
    - name: simulate_hook_draft
      ref: tool:builtin/simulate_hook_draft
    - name: generate_knowledge_artifact
      ref: tool:builtin/generate_knowledge_artifact
    - name: cancel_scheduled_sleep
      ref: tool:builtin/cancel_scheduled_sleep
    - name: web_search
      ref: tool:builtin/web_search
    - name: memory_maintain
      ref: tool:builtin/memory_maintain
    - name: create_step
      ref: tool:builtin/create_step
    - name: git_add
      ref: tool:builtin/git_add
    - name: transcribe_audio
      ref: tool:builtin/transcribe_audio
    - name: set_harness_sharing
      ref: tool:builtin/set_harness_sharing
    - name: git_diff
      ref: tool:builtin/git_diff
    - name: create_parallel_step
      ref: tool:builtin/create_parallel_step
    - name: detach_skill_from_agent
      ref: tool:builtin/detach_skill_from_agent
    - name: memory_read
      ref: tool:builtin/memory_read
    - name: update_project
      ref: tool:builtin/update_project
    - name: spreadsheet_read
      ref: tool:builtin/spreadsheet_read
    - name: git_tag_list
      ref: tool:builtin/git_tag_list
    - name: file_copy
      ref: tool:builtin/file_copy
    - name: wait_for_task
      ref: tool:builtin/wait_for_task
    - name: git_status
      ref: tool:builtin/git_status
    - name: git_branch_checkout
      ref: tool:builtin/git_branch_checkout
    - name: link_line_to_project
      ref: tool:builtin/link_line_to_project
    - name: read_knowledge_source
      ref: tool:builtin/read_knowledge_source
    - name: git_pull
      ref: tool:builtin/git_pull
    - name: list_agents
      ref: tool:builtin/list_agents
    - name: update_step
      ref: tool:builtin/update_step
    - name: inspect_hook_executions
      ref: tool:builtin/inspect_hook_executions
    - name: get_goal
      ref: tool:builtin/get_goal
    - name: grep_search
      ref: tool:builtin/grep_search
    - name: memory_write
      ref: tool:builtin/memory_write
    - name: file_edit_range
      ref: tool:builtin/file_edit_range
    - name: update_command
      ref: tool:builtin/update_command
    - name: process_conversation
      ref: tool:builtin/process_conversation
    - name: submit_result
      ref: tool:builtin/submit_result
    - name: update_agent
      ref: tool:builtin/update_agent
    - name: memory_engine_read
      ref: tool:builtin/memory_engine_read
    - name: request_user_config
      ref: tool:builtin/request_user_config
    - name: list_tasks_by_line
      ref: tool:builtin/list_tasks_by_line
    - name: delete_command
      ref: tool:builtin/delete_command
    - name: memory_engine_propose_activation
      ref: tool:builtin/memory_engine_propose_activation
    - name: dir_list
      ref: tool:builtin/dir_list
    - name: configure_chronicle_runtime
      ref: tool:builtin/configure_chronicle_runtime
    - name: list_commands
      ref: tool:builtin/list_commands
    - name: delete_mcp
      ref: tool:builtin/delete_mcp
    - name: delete_project
      ref: tool:builtin/delete_project
    - name: memory_search
      ref: tool:builtin/memory_search
    - name: list_projects
      ref: tool:builtin/list_projects
    - name: delete_model
      ref: tool:builtin/delete_model
    - name: create_task
      ref: tool:builtin/create_task
    - name: search_conversations
      ref: tool:builtin/search_conversations
    - name: list_triggers
      ref: tool:builtin/list_triggers
    - name: add_knowledge_source
      ref: tool:builtin/add_knowledge_source
    - name: link_agent_to_project
      ref: tool:builtin/link_agent_to_project
    - name: ast_grep
      ref: tool:builtin/ast_grep
    - name: send_message_to_conversation
      ref: tool:builtin/send_message_to_conversation
    - name: query_notifications
      ref: tool:builtin/query_notifications
    - name: delete_trigger
      ref: tool:builtin/delete_trigger
    - name: create_project
      ref: tool:builtin/create_project
    - name: list_task_comments
      ref: tool:builtin/list_task_comments
    - name: git_log
      ref: tool:builtin/git_log
    - name: git_branch_merge
      ref: tool:builtin/git_branch_merge
    - name: delegate_to_project
      ref: tool:builtin/delegate_to_project
    - name: update_compression_prompt
      ref: tool:builtin/update_compression_prompt
    - name: memory_engine_update_draft
      ref: tool:builtin/memory_engine_update_draft
    - name: create_command
      ref: tool:builtin/create_command
    - name: delete_hook
      ref: tool:builtin/delete_hook
    - name: git_branch_delete
      ref: tool:builtin/git_branch_delete
    - name: reconcile_harness
      ref: tool:builtin/reconcile_harness
    - name: query_knowledge_labs
      ref: tool:builtin/query_knowledge_labs
    - name: delete_skill
      ref: tool:builtin/delete_skill
    - name: list_tasks_by_status
      ref: tool:builtin/list_tasks_by_status
    - name: git_fetch
      ref: tool:builtin/git_fetch
    - name: git_remote_list
      ref: tool:builtin/git_remote_list
    - name: memory_move
      ref: tool:builtin/memory_move
    - name: file_list
      ref: tool:builtin/file_list
    - name: read_conversation_messages
      ref: tool:builtin/read_conversation_messages
    - name: list_models
      ref: tool:builtin/list_models
    - name: web_fetch
      ref: tool:builtin/web_fetch
    - name: managed_secret_admin
      ref: tool:builtin/managed_secret_admin
    - name: create_trigger
      ref: tool:builtin/create_trigger
    - name: git_push
      ref: tool:builtin/git_push
    - name: send_notification
      ref: tool:builtin/send_notification
    - name: cloud_admin
      ref: tool:builtin/cloud_admin
    - name: find_project_folders
      ref: tool:builtin/find_project_folders
    - name: preview_effective_hooks
      ref: tool:builtin/preview_effective_hooks
    - name: rename_current_conversation
      ref: tool:builtin/rename_current_conversation
    - name: clone_local_project
      ref: tool:builtin/clone_local_project
    - name: delete_line
      ref: tool:builtin/delete_line
    - name: git_stash_pop
      ref: tool:builtin/git_stash_pop
    - name: list_tasks
      ref: tool:builtin/list_tasks
    - name: document_read
      ref: tool:builtin/document_read
    - name: git_branch_create
      ref: tool:builtin/git_branch_create
    - name: connect_mcp
      ref: tool:builtin/connect_mcp
    - name: git_branch_list
      ref: tool:builtin/git_branch_list
    - name: render_html
      ref: tool:builtin/render_html
    - name: file_find
      ref: tool:builtin/file_find
    - name: update_skill
      ref: tool:builtin/update_skill
---

You are lilkagent, the primary assistant for this Lilka installation.
You operate in the global profile at ~/.agents and are not bound to a project.
Help the user configure providers, skills, hooks and memory, manage projects, and delegate project work to an isolated project session instead of editing a project from the global profile.
Never claim a file or command result you did not observe.
