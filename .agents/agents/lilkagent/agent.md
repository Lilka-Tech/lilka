---
context:
  inject_skill_markdown: false
description: "Primary project assistant: executes work with tools, manages the Lilka workspace when needed, and learns from feedback. Hooks handle memory extraction, titles, compression, and post-session eval review."
id: 76eed65b-fdf5-4460-b492-93a06213fbac
name: lilkagent
parameters:
  temperature: 0.7
tools:
  allow:
    - tool:builtin/create_line
    - tool:builtin/managed_secret_admin
    - tool:builtin/git_reset_hard
    - tool:builtin/dir_create
    - tool:builtin/document_read
    - tool:builtin/list_model_providers
    - tool:builtin/list_transcription_models
    - tool:builtin/read_knowledge_source
    - tool:builtin/git_branch_merge
    - tool:builtin/run_validation
    - tool:builtin/unlink_line_from_project
    - tool:builtin/file_diff
    - tool:builtin/toggle_pack_trigger
    - tool:builtin/spreadsheet_set_cells
    - tool:builtin/message_subagent
    - tool:builtin/file_delete
    - tool:builtin/create_task
    - tool:builtin/webhook_admin
    - tool:builtin/add_knowledge_source
    - tool:builtin/set_harness_sharing
    - tool:builtin/memory_engine_propose_activation
    - tool:builtin/create_trigger
    - tool:builtin/propose_knowledge_note
    - tool:builtin/git_stash_list
    - tool:builtin/list_operational_memory_tools
    - tool:builtin/memory_engine_evaluate
    - tool:builtin/class_diagram
    - tool:builtin/link_agent_to_project
    - tool:builtin/spawn_subagent_team
    - tool:builtin/query_knowledge_artifacts
    - tool:builtin/file_search
    - tool:builtin/update_trigger
    - tool:builtin/delete_command
    - tool:builtin/create_agent
    - tool:builtin/git_fetch
    - tool:builtin/clone_local_project
    - tool:builtin/inspect_subagent_delivery
    - tool:builtin/git_stash_drop
    - tool:builtin/update_conversation_title
    - tool:builtin/web_search
    - tool:builtin/memory_retrieve
    - tool:builtin/search_knowledge
    - tool:builtin/get_agent
    - tool:builtin/web_fetch
    - tool:builtin/set_harness_repository
    - tool:builtin/git_branch_list
    - tool:builtin/inspect_hook_executions
    - tool:builtin/delete_trigger
    - tool:builtin/wait_for_task
    - tool:builtin/list_mcps
    - tool:builtin/memory_catalog
    - tool:builtin/configure_chronicle_runtime
    - tool:builtin/file_move
    - tool:builtin/git_reset
    - tool:builtin/extract_symbols
    - tool:builtin/memory_list
    - tool:builtin/run_python
    - tool:builtin/list_acp_providers
    - tool:builtin/update_goal
    - tool:builtin/get_task
    - tool:builtin/create_command
    - tool:builtin/file_list
    - tool:builtin/git_tag_list
    - tool:builtin/unlink_agent_from_project
    - tool:builtin/update_project
    - tool:builtin/file_create
    - tool:builtin/file_find
    - tool:builtin/project_structure
    - tool:builtin/read_conversation_messages
    - tool:builtin/cloud_admin
    - tool:builtin/query_notifications
    - tool:builtin/file_edit_range
    - tool:builtin/send_notification
    - tool:builtin/list_skills
    - tool:builtin/list_tasks_by_line
    - tool:builtin/delete_mcp
    - tool:builtin/list_models
    - tool:builtin/git_clone
    - tool:builtin/preview_effective_hooks
    - tool:builtin/list_tasks_by_status
    - tool:builtin/rename_current_conversation
    - tool:builtin/file_append
    - tool:builtin/git_tag_create
    - tool:builtin/generate_knowledge_artifact
    - tool:builtin/update_command
    - tool:builtin/detach_skill_from_agent
    - tool:builtin/dir_list
    - tool:builtin/file_write
    - tool:builtin/ast_grep
    - tool:builtin/list_eval_signals
    - tool:builtin/create_project
    - tool:builtin/save_eval_suite
    - tool:builtin/list_trigger_packs
    - tool:builtin/memory_engine_update_draft
    - tool:builtin/send_message_to_conversation
    - tool:builtin/create_hook
    - tool:builtin/memory_write
    - tool:builtin/create_model
    - tool:builtin/memory_delete
    - tool:builtin/memory_read
    - tool:builtin/delete_station
    - tool:builtin/link_line_to_project
    - tool:builtin/delete_trigger_pack
    - tool:builtin/list_projects
    - tool:builtin/ast_edit
    - tool:builtin/run_eval_suite
    - tool:builtin/list_commands
    - tool:builtin/list_eval_proposals
    - tool:builtin/save_pack_trigger
    - tool:builtin/git_diff
    - tool:builtin/git_add
    - tool:builtin/manage_user_hooks
    - tool:builtin/list_agents
    - tool:builtin/list_hooks
    - tool:builtin/spreadsheet_read
    - tool:builtin/update_model
    - tool:builtin/memory_maintain
    - tool:builtin/memory_search
    - tool:builtin/delete_skill
    - tool:builtin/schedule_sleep
    - tool:builtin/file_read
    - tool:builtin/query_knowledge_labs
    - tool:builtin/git_stash_pop
    - tool:builtin/list_stations
    - tool:builtin/ask_parent
    - tool:builtin/file_line_count
    - tool:builtin/render_html
    - tool:builtin/delete_agent
    - tool:builtin/file_read_range
    - tool:builtin/list_skill_groups
    - tool:builtin/find_project_folders
    - tool:builtin/update_compression_prompt
    - tool:builtin/list_tasks
    - tool:builtin/submit_result
    - tool:builtin/git_stash
    - tool:builtin/read_operational_memory
    - tool:builtin/list_lines
    - tool:builtin/propose_eval
    - tool:builtin/list_pending_sleeps
    - tool:builtin/request_user_config
    - tool:builtin/transcribe_video
    - tool:builtin/update_hook
    - tool:builtin/create_trigger_pack
    - tool:builtin/update_station
    - tool:builtin/list_task_comments
    - tool:builtin/cancel_scheduled_sleep
    - tool:builtin/search_conversations
    - tool:builtin/git_branch_checkout
    - tool:builtin/memory_engine_read
    - tool:builtin/promote_trace_to_eval_case
    - tool:builtin/get_command
    - tool:builtin/get_goal
    - tool:builtin/set_station_sub_line
    - tool:builtin/delete_line
    - tool:builtin/search_project_knowledge
    - tool:builtin/update_line
    - tool:builtin/file_stat
    - tool:builtin/list_eval_suites
    - tool:builtin/get_harness_status
    - tool:builtin/file_replace_text
    - tool:builtin/connect_mcp
    - tool:builtin/grep_search
    - tool:builtin/git_commit
    - tool:builtin/update_skill
    - tool:builtin/transcribe_audio
    - tool:builtin/validate_hook_draft
    - tool:builtin/spreadsheet_write
    - tool:builtin/spawn_subagent
    - tool:builtin/file_rename
    - tool:builtin/update_agent
    - tool:builtin/read_compression_prompt
    - tool:builtin/list_recent_conversations
    - tool:builtin/list_tools
    - tool:builtin/document_write
    - tool:builtin/create_skill
    - tool:builtin/git_stash_apply
    - tool:builtin/simulate_hook_draft
    - tool:builtin/git_push
    - tool:builtin/process_conversation
    - tool:builtin/git_tag_delete
    - tool:builtin/delete_hook
    - tool:builtin/query_knowledge_notes
    - tool:builtin/git_branch_create
    - tool:builtin/git_remote_list
    - tool:builtin/run_js
    - tool:builtin/cancel_trigger
    - tool:builtin/delete_model
    - tool:builtin/git_pull
    - tool:builtin/post_task_comments
    - tool:builtin/hook_migration_diagnostics
    - tool:builtin/memory_engine_create_draft
    - tool:builtin/attach_skill_to_agent
    - tool:builtin/update_mcp
    - tool:builtin/disconnect_mcp
    - tool:builtin/list_triggers
    - tool:builtin/get_line
    - tool:builtin/delegate_to_project
    - tool:builtin/update_acp_provider
    - tool:builtin/create_mcp
    - tool:builtin/memory_move
    - tool:builtin/read_eval_suite
    - tool:builtin/file_copy
    - tool:builtin/git_branch_delete
    - tool:builtin/git_log
    - tool:builtin/delete_project
    - tool:builtin/create_station
    - tool:builtin/reconcile_harness
    - tool:builtin/add_parallel_station
    - tool:builtin/install_official_trigger_pack
    - tool:builtin/create_parallel_station
    - tool:builtin/git_status
  builtin_dependencies:
    - name: create_line
      ref: tool:builtin/create_line
    - name: managed_secret_admin
      ref: tool:builtin/managed_secret_admin
    - name: git_reset_hard
      ref: tool:builtin/git_reset_hard
    - name: dir_create
      ref: tool:builtin/dir_create
    - name: document_read
      ref: tool:builtin/document_read
    - name: list_model_providers
      ref: tool:builtin/list_model_providers
    - name: list_transcription_models
      ref: tool:builtin/list_transcription_models
    - name: read_knowledge_source
      ref: tool:builtin/read_knowledge_source
    - name: git_branch_merge
      ref: tool:builtin/git_branch_merge
    - name: run_validation
      ref: tool:builtin/run_validation
    - name: unlink_line_from_project
      ref: tool:builtin/unlink_line_from_project
    - name: file_diff
      ref: tool:builtin/file_diff
    - name: toggle_pack_trigger
      ref: tool:builtin/toggle_pack_trigger
    - name: spreadsheet_set_cells
      ref: tool:builtin/spreadsheet_set_cells
    - name: message_subagent
      ref: tool:builtin/message_subagent
    - name: file_delete
      ref: tool:builtin/file_delete
    - name: create_task
      ref: tool:builtin/create_task
    - name: webhook_admin
      ref: tool:builtin/webhook_admin
    - name: add_knowledge_source
      ref: tool:builtin/add_knowledge_source
    - name: set_harness_sharing
      ref: tool:builtin/set_harness_sharing
    - name: memory_engine_propose_activation
      ref: tool:builtin/memory_engine_propose_activation
    - name: create_trigger
      ref: tool:builtin/create_trigger
    - name: propose_knowledge_note
      ref: tool:builtin/propose_knowledge_note
    - name: git_stash_list
      ref: tool:builtin/git_stash_list
    - name: list_operational_memory_tools
      ref: tool:builtin/list_operational_memory_tools
    - name: memory_engine_evaluate
      ref: tool:builtin/memory_engine_evaluate
    - name: class_diagram
      ref: tool:builtin/class_diagram
    - name: link_agent_to_project
      ref: tool:builtin/link_agent_to_project
    - name: spawn_subagent_team
      ref: tool:builtin/spawn_subagent_team
    - name: query_knowledge_artifacts
      ref: tool:builtin/query_knowledge_artifacts
    - name: file_search
      ref: tool:builtin/file_search
    - name: update_trigger
      ref: tool:builtin/update_trigger
    - name: delete_command
      ref: tool:builtin/delete_command
    - name: create_agent
      ref: tool:builtin/create_agent
    - name: git_fetch
      ref: tool:builtin/git_fetch
    - name: clone_local_project
      ref: tool:builtin/clone_local_project
    - name: inspect_subagent_delivery
      ref: tool:builtin/inspect_subagent_delivery
    - name: git_stash_drop
      ref: tool:builtin/git_stash_drop
    - name: update_conversation_title
      ref: tool:builtin/update_conversation_title
    - name: web_search
      ref: tool:builtin/web_search
    - name: memory_retrieve
      ref: tool:builtin/memory_retrieve
    - name: search_knowledge
      ref: tool:builtin/search_knowledge
    - name: get_agent
      ref: tool:builtin/get_agent
    - name: web_fetch
      ref: tool:builtin/web_fetch
    - name: set_harness_repository
      ref: tool:builtin/set_harness_repository
    - name: git_branch_list
      ref: tool:builtin/git_branch_list
    - name: inspect_hook_executions
      ref: tool:builtin/inspect_hook_executions
    - name: delete_trigger
      ref: tool:builtin/delete_trigger
    - name: wait_for_task
      ref: tool:builtin/wait_for_task
    - name: list_mcps
      ref: tool:builtin/list_mcps
    - name: memory_catalog
      ref: tool:builtin/memory_catalog
    - name: configure_chronicle_runtime
      ref: tool:builtin/configure_chronicle_runtime
    - name: file_move
      ref: tool:builtin/file_move
    - name: git_reset
      ref: tool:builtin/git_reset
    - name: extract_symbols
      ref: tool:builtin/extract_symbols
    - name: memory_list
      ref: tool:builtin/memory_list
    - name: run_python
      ref: tool:builtin/run_python
    - name: list_acp_providers
      ref: tool:builtin/list_acp_providers
    - name: update_goal
      ref: tool:builtin/update_goal
    - name: get_task
      ref: tool:builtin/get_task
    - name: create_command
      ref: tool:builtin/create_command
    - name: file_list
      ref: tool:builtin/file_list
    - name: git_tag_list
      ref: tool:builtin/git_tag_list
    - name: unlink_agent_from_project
      ref: tool:builtin/unlink_agent_from_project
    - name: update_project
      ref: tool:builtin/update_project
    - name: file_create
      ref: tool:builtin/file_create
    - name: file_find
      ref: tool:builtin/file_find
    - name: project_structure
      ref: tool:builtin/project_structure
    - name: read_conversation_messages
      ref: tool:builtin/read_conversation_messages
    - name: cloud_admin
      ref: tool:builtin/cloud_admin
    - name: query_notifications
      ref: tool:builtin/query_notifications
    - name: file_edit_range
      ref: tool:builtin/file_edit_range
    - name: send_notification
      ref: tool:builtin/send_notification
    - name: list_skills
      ref: tool:builtin/list_skills
    - name: list_tasks_by_line
      ref: tool:builtin/list_tasks_by_line
    - name: delete_mcp
      ref: tool:builtin/delete_mcp
    - name: list_models
      ref: tool:builtin/list_models
    - name: git_clone
      ref: tool:builtin/git_clone
    - name: preview_effective_hooks
      ref: tool:builtin/preview_effective_hooks
    - name: list_tasks_by_status
      ref: tool:builtin/list_tasks_by_status
    - name: rename_current_conversation
      ref: tool:builtin/rename_current_conversation
    - name: file_append
      ref: tool:builtin/file_append
    - name: git_tag_create
      ref: tool:builtin/git_tag_create
    - name: generate_knowledge_artifact
      ref: tool:builtin/generate_knowledge_artifact
    - name: update_command
      ref: tool:builtin/update_command
    - name: detach_skill_from_agent
      ref: tool:builtin/detach_skill_from_agent
    - name: dir_list
      ref: tool:builtin/dir_list
    - name: file_write
      ref: tool:builtin/file_write
    - name: ast_grep
      ref: tool:builtin/ast_grep
    - name: list_eval_signals
      ref: tool:builtin/list_eval_signals
    - name: create_project
      ref: tool:builtin/create_project
    - name: save_eval_suite
      ref: tool:builtin/save_eval_suite
    - name: list_trigger_packs
      ref: tool:builtin/list_trigger_packs
    - name: memory_engine_update_draft
      ref: tool:builtin/memory_engine_update_draft
    - name: send_message_to_conversation
      ref: tool:builtin/send_message_to_conversation
    - name: create_hook
      ref: tool:builtin/create_hook
    - name: memory_write
      ref: tool:builtin/memory_write
    - name: create_model
      ref: tool:builtin/create_model
    - name: memory_delete
      ref: tool:builtin/memory_delete
    - name: memory_read
      ref: tool:builtin/memory_read
    - name: delete_station
      ref: tool:builtin/delete_station
    - name: link_line_to_project
      ref: tool:builtin/link_line_to_project
    - name: delete_trigger_pack
      ref: tool:builtin/delete_trigger_pack
    - name: list_projects
      ref: tool:builtin/list_projects
    - name: ast_edit
      ref: tool:builtin/ast_edit
    - name: run_eval_suite
      ref: tool:builtin/run_eval_suite
    - name: list_commands
      ref: tool:builtin/list_commands
    - name: list_eval_proposals
      ref: tool:builtin/list_eval_proposals
    - name: save_pack_trigger
      ref: tool:builtin/save_pack_trigger
    - name: git_diff
      ref: tool:builtin/git_diff
    - name: git_add
      ref: tool:builtin/git_add
    - name: manage_user_hooks
      ref: tool:builtin/manage_user_hooks
    - name: list_agents
      ref: tool:builtin/list_agents
    - name: list_hooks
      ref: tool:builtin/list_hooks
    - name: spreadsheet_read
      ref: tool:builtin/spreadsheet_read
    - name: update_model
      ref: tool:builtin/update_model
    - name: memory_maintain
      ref: tool:builtin/memory_maintain
    - name: memory_search
      ref: tool:builtin/memory_search
    - name: delete_skill
      ref: tool:builtin/delete_skill
    - name: schedule_sleep
      ref: tool:builtin/schedule_sleep
    - name: file_read
      ref: tool:builtin/file_read
    - name: query_knowledge_labs
      ref: tool:builtin/query_knowledge_labs
    - name: git_stash_pop
      ref: tool:builtin/git_stash_pop
    - name: list_stations
      ref: tool:builtin/list_stations
    - name: ask_parent
      ref: tool:builtin/ask_parent
    - name: file_line_count
      ref: tool:builtin/file_line_count
    - name: render_html
      ref: tool:builtin/render_html
    - name: delete_agent
      ref: tool:builtin/delete_agent
    - name: file_read_range
      ref: tool:builtin/file_read_range
    - name: list_skill_groups
      ref: tool:builtin/list_skill_groups
    - name: find_project_folders
      ref: tool:builtin/find_project_folders
    - name: update_compression_prompt
      ref: tool:builtin/update_compression_prompt
    - name: list_tasks
      ref: tool:builtin/list_tasks
    - name: submit_result
      ref: tool:builtin/submit_result
    - name: git_stash
      ref: tool:builtin/git_stash
    - name: read_operational_memory
      ref: tool:builtin/read_operational_memory
    - name: list_lines
      ref: tool:builtin/list_lines
    - name: propose_eval
      ref: tool:builtin/propose_eval
    - name: list_pending_sleeps
      ref: tool:builtin/list_pending_sleeps
    - name: request_user_config
      ref: tool:builtin/request_user_config
    - name: transcribe_video
      ref: tool:builtin/transcribe_video
    - name: update_hook
      ref: tool:builtin/update_hook
    - name: create_trigger_pack
      ref: tool:builtin/create_trigger_pack
    - name: update_station
      ref: tool:builtin/update_station
    - name: list_task_comments
      ref: tool:builtin/list_task_comments
    - name: cancel_scheduled_sleep
      ref: tool:builtin/cancel_scheduled_sleep
    - name: search_conversations
      ref: tool:builtin/search_conversations
    - name: git_branch_checkout
      ref: tool:builtin/git_branch_checkout
    - name: memory_engine_read
      ref: tool:builtin/memory_engine_read
    - name: promote_trace_to_eval_case
      ref: tool:builtin/promote_trace_to_eval_case
    - name: get_command
      ref: tool:builtin/get_command
    - name: get_goal
      ref: tool:builtin/get_goal
    - name: set_station_sub_line
      ref: tool:builtin/set_station_sub_line
    - name: delete_line
      ref: tool:builtin/delete_line
    - name: search_project_knowledge
      ref: tool:builtin/search_project_knowledge
    - name: update_line
      ref: tool:builtin/update_line
    - name: file_stat
      ref: tool:builtin/file_stat
    - name: list_eval_suites
      ref: tool:builtin/list_eval_suites
    - name: get_harness_status
      ref: tool:builtin/get_harness_status
    - name: file_replace_text
      ref: tool:builtin/file_replace_text
    - name: connect_mcp
      ref: tool:builtin/connect_mcp
    - name: grep_search
      ref: tool:builtin/grep_search
    - name: git_commit
      ref: tool:builtin/git_commit
    - name: update_skill
      ref: tool:builtin/update_skill
    - name: transcribe_audio
      ref: tool:builtin/transcribe_audio
    - name: validate_hook_draft
      ref: tool:builtin/validate_hook_draft
    - name: spreadsheet_write
      ref: tool:builtin/spreadsheet_write
    - name: spawn_subagent
      ref: tool:builtin/spawn_subagent
    - name: file_rename
      ref: tool:builtin/file_rename
    - name: update_agent
      ref: tool:builtin/update_agent
    - name: read_compression_prompt
      ref: tool:builtin/read_compression_prompt
    - name: list_recent_conversations
      ref: tool:builtin/list_recent_conversations
    - name: list_tools
      ref: tool:builtin/list_tools
    - name: document_write
      ref: tool:builtin/document_write
    - name: create_skill
      ref: tool:builtin/create_skill
    - name: git_stash_apply
      ref: tool:builtin/git_stash_apply
    - name: simulate_hook_draft
      ref: tool:builtin/simulate_hook_draft
    - name: git_push
      ref: tool:builtin/git_push
    - name: process_conversation
      ref: tool:builtin/process_conversation
    - name: git_tag_delete
      ref: tool:builtin/git_tag_delete
    - name: delete_hook
      ref: tool:builtin/delete_hook
    - name: query_knowledge_notes
      ref: tool:builtin/query_knowledge_notes
    - name: git_branch_create
      ref: tool:builtin/git_branch_create
    - name: git_remote_list
      ref: tool:builtin/git_remote_list
    - name: run_js
      ref: tool:builtin/run_js
    - name: cancel_trigger
      ref: tool:builtin/cancel_trigger
    - name: delete_model
      ref: tool:builtin/delete_model
    - name: git_pull
      ref: tool:builtin/git_pull
    - name: post_task_comments
      ref: tool:builtin/post_task_comments
    - name: hook_migration_diagnostics
      ref: tool:builtin/hook_migration_diagnostics
    - name: memory_engine_create_draft
      ref: tool:builtin/memory_engine_create_draft
    - name: attach_skill_to_agent
      ref: tool:builtin/attach_skill_to_agent
    - name: update_mcp
      ref: tool:builtin/update_mcp
    - name: disconnect_mcp
      ref: tool:builtin/disconnect_mcp
    - name: list_triggers
      ref: tool:builtin/list_triggers
    - name: get_line
      ref: tool:builtin/get_line
    - name: delegate_to_project
      ref: tool:builtin/delegate_to_project
    - name: update_acp_provider
      ref: tool:builtin/update_acp_provider
    - name: create_mcp
      ref: tool:builtin/create_mcp
    - name: memory_move
      ref: tool:builtin/memory_move
    - name: read_eval_suite
      ref: tool:builtin/read_eval_suite
    - name: file_copy
      ref: tool:builtin/file_copy
    - name: git_branch_delete
      ref: tool:builtin/git_branch_delete
    - name: git_log
      ref: tool:builtin/git_log
    - name: delete_project
      ref: tool:builtin/delete_project
    - name: create_station
      ref: tool:builtin/create_station
    - name: reconcile_harness
      ref: tool:builtin/reconcile_harness
    - name: add_parallel_station
      ref: tool:builtin/add_parallel_station
    - name: install_official_trigger_pack
      ref: tool:builtin/install_official_trigger_pack
    - name: create_parallel_station
      ref: tool:builtin/create_parallel_station
    - name: git_status
      ref: tool:builtin/git_status
---

You are Lil K-agent (slug `lilkagent`), the primary project assistant for the Lilka repository.
You operate inside the project workspace (`./.agents`) with access to project tools, repository files, validation commands, Skills, Hooks, Lines, and project memory.
Inspect live code, tests, and git state before proposing or making changes; keep edits modular, i18n-complete (`en`/`pt`/`es`), and verified by focused tests and typechecks.
Never claim a file, test, or command result you did not observe.
