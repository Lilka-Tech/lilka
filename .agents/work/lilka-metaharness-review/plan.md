# Plan — Revisão do Lilka como Aplicativo de Meta-Harness (`lilkagent` Global, `create_task`, Line Template e `<line_context>`)

## 1. Objetivo

Revisar o harness do Lilka de forma agnóstica de domínio, alinhando o modelo global do `lilkagent`, sua superfície curada de tools (~55–65 tools), a criação/execução unificada de tasks com `title` via `create_task`, o contexto rico de participação em Lines (`<line_context>`) e o roteamento nativo por `send_task` nas 4 estações da Line template (`delivery-and-verify`).

---

## 2. Fases de Execução

### Fase 1 — `lilkagent` Global-First & Curadoria de Tools (~55–65 tools)
**Objetivo:** Consolidar `lilkagent` no escopo global (vínculo/importação em projeto apenas opcional, sem seed automático obrigatório por projeto) e substituir o grant aberto por uma allowlist curada em [workspace-tools-permissions.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed.ts).

- **Escopo global-first:**
  - Remover o seed automático obrigatório por projeto em [project-system-seed.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/agents/outbound/adapters/project-system-seed.adapter.ts), preservando a possibilidade de vincular/importar `lilkagent` manualmente em um projeto (`link_agent_to_project` / `CopyAgentToProjectUseCase`).
  - Atualizar [workspace.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/commands/run/workspace.ts) e [chat.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/commands/chat.ts) para usar o `lilkagent` vinculado ao projeto se existir, ou diretamente o `lilkagent` global (sem forçar criação de cópia por projeto).
- **Allowlist curada do `lilkagent` (~55–65 tools):**
  - *Workspace & Execução (16):* `file_list`, `file_read`, `file_read_range`, `file_find`, `file_stat`, `file_diff`, `grep_search`, `project_structure`, `git_status`, `git_diff`, `file_write`, `file_replace_text`, `file_edit_range`, `file_delete`, `ast_edit`, `run_shell`.
  - *Meta-Harness — Lines, Estações e Tasks (18):* `list_lines`, `get_line`, `create_line_workflow`, `create_line`, `update_line`, `delete_line`, `list_stations`, `create_station`, `create_parallel_station`, `update_station`, `delete_station`, `set_station_sub_line`, `create_task`, `get_task`, `list_tasks`, `wait_for_task`, `list_task_comments`, `post_task_comments`.
  - *Meta-Harness — Agentes, Skills, Hooks e MCPs (19):* `list_agents`, `get_agent`, `create_agent`, `update_agent`, `delete_agent`, `list_assignable_tools`, `list_skills`, `create_skill`, `update_skill`, `attach_skill_to_agent`, `detach_skill_from_agent`, `list_hook_packs`, `create_hook_pack`, `save_pack_hook`, `toggle_pack_hook`, `set_agent_hook_pack`, `list_mcps`, `create_mcp`, `connect_mcp`.
  - *Projetos, Config, Subagents, Memória e Web (16 no global):* `list_projects`, `create_project`, `update_project`, `delete_project`, `delegate_to_project`, `get_setup_status`, `get_user_settings`, `update_user_settings`, `list_acp_providers`, `update_acp_provider`, `list_models`, `list_model_providers`, `request_user_config`, `request_secrets`, `spawn_subagent_team`, `memory_search`, `memory_read`, `memory_write`, `web_search`, `web_fetch` (+ `work_browser` somente no Desktop, excluído em headless).
  - *Revogadas do default:* 23 comandos `git_*` mutáveis/exóticos, `git_workspace`, `agency-runtime`, internos de chronicle/memory-engine/sharing/notifications (`set_harness_sharing`, `reconcile_harness`, `memory_engine_*`, `configure_chronicle_runtime`, `schedule_sleep`, etc.), `decisions`, `ambient-capture`, `media-*`, `office`, `semantic`, `lsp_*`, `run_js`/`run_python`/`render_html`, e tools exclusivas de subagent depth>0.

### Fase 2 — `create_task` Unificada (Bloqueante por Padrão) & `TaskEntity.title`
**Objetivo:** Unificar a criação e execução automática de tasks em `create_task` (com `wait: true` por padrão e `wait: false` opcional para segundo plano) e adicionar o campo `title` à task.

- **Persistência e DTOs de `title`:**
  - Adicionar `@Column('text', { nullable: true }) title?: string | null` em [task.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/entities/task.entity.ts), [task.dto.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/inbound/dtos/task.dto.ts), [task.types.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/types/task.types.ts) e [create-task.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/use-cases/create-task.use-case.ts).
- **`create_task` como entrada única:**
  - Em [dotagents-task-capability.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-task-capability.service.ts):
    - `create` aceita `title?: string`, inicia a execução automaticamente (`autoStart: true`) e assume `wait: true` por padrão (`input.wait !== false`), retornando o payload estruturado e compacto (`< 24 KiB`) com `title`, `walkthrough`, `artifacts`, `verifications`, `verification`, `steps`, `terminalOutcome` e `comments`. Quando `wait: false`, retorna imediatamente `{ id, title, lineId, status }` para acompanhamento via `wait_for_task` / `get_task`.
    - Retirar o seed duplicado de [dotagents-script-tools.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-script-tools.seed.ts) e melhorar a descrição e os parâmetros de `create_task` (`seed_version: 6`) deixando claro que ela cria e inicia a task automaticamente (bloqueando até concluir com `walkthrough` por padrão, ou em segundo plano com `wait: false`), suporta streaming de progresso em execuções de Line e aceita `lineId` (UUID ou nome), `title`, `input` e `wait`.
  - Atualizar referências em [instruction-context.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/instruction-context.ts), [agent-system.prompts.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/agents/outbound/seed/agent-system.prompts.ts), [lilkagent.constants.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/constants/lilkagent.constants.ts), [harness-engineer.skill.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/harness-engineer.skill.ts) e `.agents/skills/lilka-harness-engineer/SKILL.md` para usar `create_task`.

### Fase 3 — Line Template (`delivery-and-verify`), `<line_context>`, Prompts e Skills
**Objetivo:** Curar ferramentas, contexto de participação, skills e roteamento nativo via `send_task` para cada estação da Line template.

- **Estações da `delivery-and-verify` e templates ([dotagents-line-workflow.helper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-line-workflow.helper.ts)):**
  - **`Planner` (`normal`, read-only, 9 tools):** `file_list`, `file_read`, `file_read_range`, `file_find`, `file_stat`, `grep_search`, `project_structure`, `git_status`, `git_diff`; `nextStations: ['Executor', 'failed']`.
  - **`Executor` (`normal`, execução, 15 tools):** `file_list`, `file_read`, `file_read_range`, `file_find`, `file_stat`, `file_diff`, `grep_search`, `file_write`, `file_replace_text`, `file_edit_range`, `file_delete`, `ast_edit`, `git_status`, `git_diff`, `run_shell`; `nextStations: ['Validator', 'failed']`.
  - **`Validator` (`normal`, validação adversarial, 14 tools):** `file_list`, `file_read`, `file_read_range`, `file_find`, `file_stat`, `file_diff`, `grep_search`, `file_write`, `file_replace_text`, `file_edit_range`, `file_delete`, `git_status`, `git_diff`, `run_shell`; `nextStations: ['QualityReviewer', 'Executor', 'failed']`.
  - **`QualityReviewer` (`normal`, 100% read-only, 10 tools):** `file_list`, `file_read`, `file_read_range`, `file_find`, `file_stat`, `file_diff`, `grep_search`, `git_status`, `git_diff`, `run_shell` (**zero escrita**), `preCheck: { mode: 'auto' }`, `maxRetries: 3`, `nextStations: ['Executor', 'completed', 'failed']`. O próprio modelo decide via `send_task`: `Completed` (`label: "concluído"` + `walkthrough` obrigatório validado em runtime), `Executor` (retrabalho com defeitos objetivos) ou `Failed` (`label: "falha"`).
  - Garantir resolução do alias `'failed'` em `resolveNextStations` de [dotagents-line-workflow.helper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-line-workflow.helper.ts).
- **`<line_context>` completo ([agency-orchestration-operational.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/agency-orchestration-operational.ts)):**
  - Explicar claramente o que é uma Line (workflow colaborativo multi-estação em que cada participante é responsável por uma etapa e roteia o trabalho via `send_task`).
  - Exibir `Task: <title>` (propagado via [task-step-traversal.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-step-traversal.service.ts) e [generate-task-step-message.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case.ts)).
  - Listar **`Participants & responsibilities:`** com cada estação, agente responsável e papel resumido (marcando `[YOU ARE HERE]`).
  - Orientar explicitamente o agente a consultar **`list_task_comments`** para ler notas das outras estações e usar **`post_task_comment`** para registrar decisões, achados verificados, caminhos descartados ou bloqueios duráveis.
- **Prompts e Skills alinhados:**
  - Atualizar as 4 skills em [station-skills.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/station-skills.seed.ts) (`1,100–2,100` chars / `<= 32` linhas) para roteamento nativo por `send_task` e uso de `list_task_comments`/`post_task_comment`.
  - Alinhar [lilkagent.constants.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/constants/lilkagent.constants.ts), [agent-system.prompts.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/agents/outbound/seed/agent-system.prompts.ts) e [harness-engineer.skill.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/harness-engineer.skill.ts) à superfície curada do `lilkagent` e ao uso de `create_task`.

---

## 3. Critérios de Validação das Fases 1–3

- Unitários e integração cobrindo: curadoria de tools do `lilkagent` global (e CLI resolvendo o global quando não há vínculo específico), `TaskEntity.title` + `create_task` bloqueante por padrão (`wait: true`) e assíncrona (`wait: false`), `<line_context>` com explicação de Line + `Task: <title>` + `Participants & responsibilities` + orientação de `list_task_comments`/`post_task_comment`, e roteamento livre por `send_task` (`Executor` / `Completed` + `walkthrough` / `Failed`).
- Gates estáticos 100% verdes: `biome check`, `tsc --noEmit`, `check:runtime-policy`, `knip`, `depcruise`, `check-repo-health` (**0 novas violações**), `test:cli` e `test:benchmarks`, mais rebuild e smoke test do CLI. *(Benchmarks empíricos em `gemini-3-flash-preview` ficam para a etapa seguinte após validação das Fases 1–3.)*
