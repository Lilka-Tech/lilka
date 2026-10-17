# Task Comments

## 1. Propósito

Persiste comentários de usuários e agentes em tasks em execução ou concluídas — anotações com corpo de texto e evidências opcionais (mensagens, traces, arquivos, revisões). Suporta paginação por step e attempt; intervenções externas ficam no escopo da task, sem serem atribuídas ao step em execução.

## 2. Entidades principais

**`TaskCommentEntity`** (`task-comments/domain/entities/task-comment.entity.ts`):

- `id`, `taskId`, `body`, `createdAt`
- `authorType` (`user`, etc.), `authorName`
- Escopo opcional: `stepId`, `attempt`
- `evidence` — array de referências tipadas (`message`, `trace_event`, `tool_event`, `file`, `revision`, `comment`)

## 3. Procedures tRPC

Expostas via **`TaskRouter`** (módulo `tasks`):

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryTaskComments` | Query | Lista paginada (taskId, stepId?, attempt?, cursor, limit) |
| `postTaskComment` | Mutation | Adiciona comentário humano (`authorType: user`) |

## 4. Workspace e agentes externos

As workspace tools `list_task_comments` e `post_task_comments` permitem que um agente autorizado consulte ou registre comentários em uma task do projeto ativo. A tool de escrita atribui o comentário ao agente atual (`authorType: agent`) e deixa `stepId`/`attempt` vazios, pois o agente externo não é o executor daquele step.

Um comentário é contexto durável para o usuário e para os próximos agentes. Publicá-lo não reinicia, retoma ou altera a execução da task. O acesso exige que a task pertença ao projeto ativo; o serviço continua validando os limites de tamanho e as referências de evidência.

## 5. Fluxos de execução

1. Usuário comenta no Task Workflow UI durante ou após execução.
2. `TaskCommentService.append` valida task, persiste comentário e evidências.
3. `TaskCommentService.list` retorna página ordenada para timeline da task.

## 6. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Tasks | FK `taskId`, procedures no task router |
| Execution Traces | evidências `trace_event` |
| Messages | evidências `message` |

## 7. Arquivos-chave

- `src/server/lilka/task-comments/task-comments.module.ts`
- `src/server/lilka/task-comments/domain/entities/task-comment.entity.ts`
- `src/server/lilka/task-comments/domain/services/task-comment.service.ts`
- `src/server/lilka/tasks/inbound/routers/task.router.ts` — endpoints expostos
