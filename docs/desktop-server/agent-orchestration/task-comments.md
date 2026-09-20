# Task Comments

## 1. Propósito

Persiste **comentários humanos** em tasks em execução ou concluídas — anotações com corpo de texto e evidências opcionais (mensagens, traces, arquivos, revisões). Suporta paginação por step e attempt.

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
| `postTaskComment` | Mutation | Adiciona comentário (`authorType: user`, `authorName: Human`) |

## 4. Fluxos de execução

1. Usuário comenta no Task Workflow UI durante ou após execução.
2. `TaskCommentService.append` valida task, persiste comentário e evidências.
3. `TaskCommentService.list` retorna página ordenada para timeline da task.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Tasks | FK `taskId`, procedures no task router |
| Execution Traces | evidências `trace_event` |
| Messages | evidências `message` |

## 6. Arquivos-chave

- `src/server/lilka/task-comments/task-comments.module.ts`
- `src/server/lilka/task-comments/domain/entities/task-comment.entity.ts`
- `src/server/lilka/task-comments/domain/services/task-comment.service.ts`
- `src/server/lilka/tasks/inbound/routers/task.router.ts` — endpoints expostos
