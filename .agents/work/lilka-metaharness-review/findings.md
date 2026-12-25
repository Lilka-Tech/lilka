# Findings & Walkthrough — Revisão do Lilka como Aplicativo de Meta-Harness (Fases 1–3)

## 1. Resumo das Alterações Implementadas

### Fase 1 — `lilkagent` Global-First & Curadoria de Tools
- **Escopo global-first:** [project-system-seed.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/agents/outbound/adapters/project-system-seed.adapter.ts) deixou de clonar automaticamente o `lilkagent` ao criar projetos novos, preservando o vínculo/importação opcional. [workspace.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/commands/run/workspace.ts) e [chat.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/commands/chat.ts) passam a usar o `lilkagent` vinculado ao projeto se existir, ou diretamente o `lilkagent` global (`scopeProjectId: null`, com suporte a `--skills-dir` preservado por projeto).
- **Allowlist curada em [workspace-tools-permissions.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed.ts):**
  - Substituiu os grants abertos de grupos (antes 289 tools no global / 186 no projeto) por uma allowlist explícita verificada 1-para-1 no catálogo: **73 tools** no `lilkagent` global em headless (16 workspace/execução, 18 Lines/estações/tasks, 19 agentes/skills/hooks/MCPs, 10 runtime compartilhado, 10 escopo global), **63 tools** em projetos locais com `lilkagent` vinculado opcionalmente, e grupo `work_browser` restrito ao Desktop (`!isLilkaHeadless()`).
  - Converge bancos existentes de forma idempotente revogando tools built-in fora da allowlist e preservando tools customizadas do usuário.

### Fase 2 — `create_task` Unificada (Bloqueante por Padrão) & `TaskEntity.title`
- **`TaskEntity.title`:** adicionada coluna nullable `title` em [task.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/entities/task.entity.ts) (reconciliada de forma aditiva em bancos SQLite existentes via `ensureAdditiveSqliteSchema`), propagada em [task.dto.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/inbound/dtos/task.dto.ts), [task.types.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/types/task.types.ts), [create-task.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/use-cases/create-task.use-case.ts), [task.repository.adapter.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/outbound/adapters/task.repository.adapter.ts) e [task-response.mapper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/inbound/mappers/task-response.mapper.ts).
- **`create_task` unificada em [dotagents-task-capability.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-task-capability.service.ts) e [dotagents-script-tools.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/seed/dotagents-script-tools.seed.ts) (`seed_version: 7`):**
  - Inicia a task automaticamente (`autoStart: true`) e bloqueia por padrão (`wait: true`), transmitindo progresso ao vivo (`AsyncGenerator` com `streaming: true`), propagando cancelamento (`abortSignal`) e retornando payload compacto `< 24 KiB` com `title`, `walkthrough`, `artifacts`, `verifications`, `verification`, `steps`, `terminalOutcome` e `comments`.
  - Com `wait: false`, inicia em segundo plano e retorna imediatamente `{ id, title, type, lineId, status }` para acompanhamento via `wait_for_task` / `get_task`.
  - Wiring alinhado em [tool-search.engine.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/domain/services/tool-search.engine.ts), [discovery-tool-set.builder.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/adapters/discovery-tool-set.builder.ts), [instruction-context.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/instruction-context.ts), [tool-loop-guard.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/tool-loop-guard.ts) e [dotagents-snapshot.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/utils/dotagents-snapshot.ts).

### Fase 3 — `delivery-and-verify`, `<line_context>`, Prompts e Skills
- **Line template curada em [dotagents-line-workflow.helper.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/application/services/dotagents-line-workflow.helper.ts) e convergência v2 em [default-lines.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/bootstrap/default-lines.seed.ts):**
  - `Planner` (9 tools read-only, `nextStations: ['Executor', 'failed']`), `Executor` (15 tools, `nextStations: ['Validator', 'failed']`), `Validator` (14 tools, `nextStations: ['QualityReviewer', 'Executor', 'failed']`) e `QualityReviewer` (`normal`, 10 tools 100% read-only sem escrita, `preCheck: { mode: 'auto' }`, `maxRetries: 3`, `nextStations: ['Executor', 'completed', 'failed']`).
  - Confirmado em runtime e testes: `preCheck` executa normalmente em estação `normal` que o declara, e `send_task` do `QualityReviewer` exige `walkthrough` (>= 20 chars) + `label: "concluído"` ao concluir, libera retrabalho para `Executor` sem `walkthrough` e encerra direto em `Failed` (`label: "falha"`).
- **`<line_context>` completo em [agency-orchestration-operational.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/agency-orchestration-operational.ts), [task-step-traversal.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-step-traversal.service.ts) e [generate-task-step-message.use-case.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case.ts):**
  - Explica o conceito de Line colaborativa multi-estação, exibe `Task: <title>`, lista `Participants & responsibilities:` com agente e responsabilidade de cada estação (`[YOU ARE HERE]`) e orienta consulta em `list_task_comments` e registro durável via `post_task_comment` (sem injetar conteúdo automaticamente).
- **Prompts e skills sincronizados:** [station-skills.seed.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/station-skills.seed.ts) (`1,455–2,071` chars / `<= 20` linhas), [lilkagent.constants.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/shared/constants/lilkagent.constants.ts) (`2,417` chars), [agent-system.prompts.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/agents/outbound/seed/agent-system.prompts.ts) (`2,391` chars), [harness-engineer.skill.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/seed/harness-engineer.skill.ts), [skill.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-harness-engineer/skill.md) e [skill.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-agent-agency-architect/skill.md).

---

## 2. Evidências de Validação

| Gate / Suíte | Resultado |
| --- | --- |
| `bun run check:runtime-policy` | PASS |
| `tsc --noEmit` | PASS (`0` erros) |
| `biome check` (arquivos alterados Fases 1–3) | PASS (`0` erros) |
| `knip` | PASS (`0` issues) |
| `depcruise` | PASS (`0` violações em `3.487` módulos) |
| `check-repo-health.ts` (arquivos alterados Fases 1–3) | PASS (`0` novas violações) |
| Suíte unitária servidor (`agents`, `tools`, `tasks`, `messages`, `skills`) | `1.756` pass em 224 arquivos (`0` falhas nas alterações; 4 falhas pré-existentes fora de escopo) |
| `bun run test:cli` (unit + integração CLI) | PASS (100% verde) |
| `bun run test:benchmarks` | PASS (`55` Bun + `13` Python) |
| Rebuild & smoke CLI macOS (`dist-lilka-cli`) | PASS (`22.68 MiB`, `lilka --version` = `0.2.0`, `lilka doctor --output json --ephemeral` = `healthy: true`, `7/7` pass, `0` fail) |

## 3. Próximo Passo (Etapa Empírica)
- Rebuild do tarball Linux x64 (`dist-lilka-cli-linux/lilka-cli-linux-x64.tar.gz`) e rodada comparativa com `gemini-3-flash-preview` em `hard-stateful` e Harbor `terminal-bench@2.0` quando autorizado.
