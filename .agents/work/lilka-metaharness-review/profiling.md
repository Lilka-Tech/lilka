# Profiling — Revisão do Lilka como Aplicativo de Meta-Harness

## 1. Arquitetura Real do `lilkagent` (Global-First) e Curadoria de Tools

### 1.1 Escopo do `lilkagent` no código atual
- O `lilkagent` canônico é semeado globalmente em `~/.agents/` por [global-default-agent.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/agents/outbound/seed/global-default-agent.seed.ts).
- Atualmente [project-system-seed.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/agents/outbound/adapters/project-system-seed.adapter.ts), [workspace.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/commands/run/workspace.ts) e [chat.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/commands/chat.ts) criam automaticamente um clone de `lilkagent` em todo projeto novo. Pelo modelo do produto, `lilkagent` vive no global podendo ser importado/vinculado opcionalmente a um projeto — sem seed automático obrigatório por projeto.

### 1.2 Raio-X das tools atuais ([workspace-tools-permissions.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed.ts))
Hoje o seeder concede grupos inteiros com uma blocklist curta, expondo **289 tools** no `lilkagent` global (e **186** quando copiado em projeto):

| Grupo atual no global | Qtd | Ruído identificado |
| --- | :---: | --- |
| `harness-control` | 67 | `set_harness_sharing`, `set_harness_repository`, `reconcile_harness`, `read_compression_prompt`, `update_compression_prompt`, `schedule_sleep`, `cancel_scheduled_sleep`, `list_pending_sleeps`, `propose_improvement`, `import_memory` |
| `workspace` | 65 | `memory_engine_*`, `configure_chronicle_runtime`, `memory_maintain`, `memory_catalog`, `memory_move`, `generate_knowledge_artifact`, `query_knowledge_*`, `query_notifications`, `send_notification`, `send_message_to_conversation`, `update_conversation_title`, `get_goal`/`update_goal`, `run_validation` |
| `work_browser` | 45 | Necessário apenas no Desktop (já excluído em headless) |
| `git` | 25 | 23 comandos mutáveis/exóticos (`git_reset_hard`, `git_push`, `git_tag_*`, `git_stash_*`, `git_branch_*`, etc.) além de `git_status`/`git_diff` |
| `filesystem` + `code` | 23 | `run_js`, `run_python`, `render_html`, `file_copy`, `file_move`, `file_append`, `dir_create`, `find_project_folders` |
| `git_workspace` | 12 | Exclusivo de projetos remotos sem checkout local |
| `media-*` + `ambient-capture` + `office` + `decisions` + `semantic` + `lsp` + `ai` + `agency-runtime` | 48 | Transcrição, áudio/vídeo/imagem, meetings, office, decisions, semantic, `lsp_*`, `agency-runtime` (5 tools exclusivas de estações dentro de Line), tools de subagent depth>0 (`ask_parent`, `submit_result`, `message_subagent`, `spawn_subagent`) |

---

## 2. Raio-X de `create_task`, `TaskEntity.title` e `TaskCommentEntity`

- **`create_task` ([dotagents-script-tools.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-script-tools.seed.ts), [dotagents-task-capability.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-task-capability.service.ts)):** já inicia a execução automaticamente (`autoStart: true`), resolve `lineId` por nome ou UUID e infere `type: "agency"` quando `lineId` é informado. Hoje é assíncrona por padrão e só bloqueia com `wait: true`; torná-la bloqueante por padrão (`wait: true`, retornando `walkthrough`, `artifacts`, `verifications`, `steps`, `title` compactos `< 24 KiB`, com `wait: false` opcional) unifica a experiência em uma única tool.
- **`TaskEntity` ([task.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/entities/task.entity.ts)):** não possui coluna `title`.
- **`TaskCommentEntity` ([task-comment.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/task-comments/domain/entities/task-comment.entity.ts)):** já existe com `post_task_comment` e `list_task_comments` expostos nas estações via [tool-set-builder.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts), mas `<line_context>` ainda não orienta as estações a consultar `list_task_comments` nem a registrar decisões/achados via `post_task_comment`.

---

## 3. Raio-X da Line Template (`delivery-and-verify`) e `<line_context>`

| Estação | Estado atual ([dotagents-line-workflow.helper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-line-workflow.helper.ts)) | Ajustes identificados |
| --- | --- | --- |
| **`Planner`** | `normal`, 7 tools read-only (`file_read`, `file_read_range`, `grep_search`, `file_find`, `file_list`, `git_status`, `git_diff`), `nextStations: ['Executor']` | Adicionar `project_structure` e `file_stat`; permitir `nextStations: ['Executor', 'failed']`. |
| **`Executor`** | `normal`, 12 tools, `nextStations: ['Validator']` | Adicionar `file_delete` (limpeza de temporários), `file_stat`, `file_diff`; permitir `nextStations: ['Validator', 'failed']`. |
| **`Validator`** | `normal`, 12 tools, `nextStations: ['QualityReviewer']` | Adicionar `file_delete`, `file_stat`; permitir `nextStations: ['QualityReviewer', 'Executor', 'failed']` via `send_task`. |
| **`QualityReviewer`** | `quality_gate` (sem `send_task`), 9 tools read-only | Passar para estação `normal` 100% read-only (10 tools: +`file_stat`, zero escrita), `preCheck: { mode: 'auto' }`, `maxRetries: 3`, `nextStations: ['Executor', 'completed', 'failed']` — o próprio modelo decide via `send_task` entre `Completed` (`walkthrough` obrigatório), `Executor` ou `Failed`. |

- **`<line_context>` ([agency-orchestration-operational.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/agency-orchestration-operational.ts)):** precisa explicar o que é uma Line, exibir `Task: <title>`, listar todos os participantes com papel e responsabilidade (`[YOU ARE HERE]`) e orientar o uso de `list_task_comments` / `post_task_comment`.
