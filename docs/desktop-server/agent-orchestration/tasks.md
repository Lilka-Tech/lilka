# Tasks

## 1. Propósito

Orquestra **execução de workflows** — tasks representam instâncias de trabalho (tipicamente ligadas a uma agency), com status (`pending`, `running`, `completed`, `failed`, `cancelled`), timeline de execução, analytics e streaming de eventos em tempo real.

Semântica do grafo percorrido: [workflow-model.md](workflow-model.md).

## 2. Entidades principais

**`TaskEntity`** (`tasks/domain/entities/task.entity.ts`):

- `id`, `type`, `status`, `agencyId`, `projectId`
- Metadados de input/output, variáveis de agency
- Relação com steps executados e tentativas (attempt)
- Campos de analytics (tokens, duração, agent usage)
- `dependsOnTaskId` — quando setado, bloqueia auto-start até dependência concluir

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryTasks` | Query | Lista com filtros (type, status, agencyId, projectId) |
| `queryTaskById` | Query | Task por ID |
| `queryTaskExecutionTimeline` | Query | Timeline de execução (steps, eventos) |
| `queryTasksByAgency` | Query | Tasks de uma agency |
| `queryTasksByStatus` | Query | Tasks por status |
| `createTask` | Mutation | Cria task; **auto-inicia** execução se `autoStart !== false` (default) |
| `createTasks` | Mutation | Cria batch (mesma regra de auto-start) |
| `updateTask` | Mutation | Atualiza metadados |
| `deleteTask` | Mutation | Remove task |
| `retryTask` | Mutation | Reexecuta task falha |
| `cancelTask` | Mutation | Cancela execução |
| `startTask` | Mutation | Dispara `ExecuteTaskUseCase` se status `pending` |
| `queryAgentUsage` | Query | Métricas de uso por agente |
| `queryAnalyticsDashboard` | Query | Dashboard agregado |
| `subscribeTaskExecutionEvents` | Subscription | Stream de eventos de uma task |
| `subscribeAgencyTaskExecutionEvents` | Subscription | Stream agregado por agency |

Procedures de **task comments** (`queryTaskComments`, `postTaskComment`) estão no mesmo router — ver [task-comments.md](task-comments.md).

No client: `trpc.taskRouter.*`

## 4. Fluxos de execução

1. **Criação** — task criada manualmente (Task Workflow UI), via trigger/command ou `createTask`.
2. **Auto-start** — por default, `createTask` chama `ExecuteTaskUseCase` assíncrono (salvo `autoStart: false` ou `dependsOnTaskId`).
3. **Start manual** — `startTask` para tasks que permaneceram `pending`.
4. **Live updates** — `TaskLiveEventService` emite eventos; subscriptions fazem replay + live via `TaskExecutionSubscribeGuardService`.
5. **Worktree** — execução pode usar workspace isolado via `WorktreeService`.
6. **Telemetria** — `ExecutionTraceService` registra traces por step.
7. **Terminalização** — status `completed` ou `failed` via `TaskTerminalService` (steps `final`/`fail`).

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Agencies / Steps | definição do workflow |
| Messages | geração LLM/ACP por step |
| Task Comments | anotações humanas |
| Worktrees | workspace isolado |
| Execution Traces | telemetria |
| Triggers | criação automática |
| Projects | escopo |

## 6. Arquivos-chave

- `src/server/lilka/tasks/tasks.module.ts`
- `src/server/lilka/tasks/inbound/routers/task.router.ts`
- `src/server/lilka/tasks/domain/entities/task.entity.ts`
- `src/server/lilka/tasks/domain/use-cases/execute-task.use-case.ts`
- `src/server/lilka/tasks/domain/services/task-live-event.service.ts`
