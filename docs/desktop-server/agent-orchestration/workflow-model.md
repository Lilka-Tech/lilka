# Modelo de execução de workflows (Agencies)

Guia de referência para desenhar, editar e depurar agencies. Complementa [agencies.md](agencies.md), [steps.md](steps.md) e [tasks.md](tasks.md).

## Objetos centrais

| Objeto | Papel |
|--------|-------|
| **Agency** | Grafo versionado de steps com entrypoint explícito (`entryStepId`) |
| **Step** | Unidade de trabalho — agente, sub-agency ou branch paralela |
| **Task** | Uma execução de uma agency (ou command) com timeline e outcome |

## Tipos de step (`stepKind`)

Quatro tipos reais, definidos em `STEP_KINDS`:

| `stepKind` | Quem executa | Papel |
|------------|--------------|-------|
| `normal` | Agente ou sub-agency | Trabalho; deve handoff via `send_task` para step não-terminal permitido |
| `quality_gate` | Agente revisor | Avalia pass/fail; pode retornar a step anterior permitido |
| `final` | Runtime (server) | Terminalização bem-sucedida |
| `fail` | Runtime (server) | Terminalização com falha |

**Regras:**

- Não roteie para `final` ou `fail` com `send_task` durante handoffs normais.
- O último step de trabalho chama `send_task` para o step `final` (ex.: nome "Finalizado") com outcome obrigatório.
- Steps `final`/`fail` são owned pelo servidor (`AgencyFinalStepService`, `TaskTerminalService`).

## Grafo e roteamento

### Entrypoint

- `AgencyEntity.entryStepId` define o primeiro step executável.
- Sem entrypoint válido, `createTask` falha se não houver steps executáveis na raiz.

### Destinos permitidos

- `StepEntity.allowedNextStepIds` — lista de UUIDs para onde o agente **pode** rotear.
- Se vazia, o runtime permite qualquer step não-terminal (flexível, porém ambíguo para revisão).
- **Recomendado:** preencher explicitamente em todo step que faz handoff.

### Handoff (`send_task`)

Steps `normal` devem concluir com a tool `send_task`:

```json
{
  "instruction": "Resumo, evidências, riscos e o que o próximo step deve fazer",
  "targetStepId": "<uuid-do-step-destino>"
}
```

- `targetStepId` deve estar em `allowedNextStepIds` do step atual.
- Frases como "próximo, implemente" **não** substituem handoff — o runtime emite um nudge e falha a task se o handoff for inválido.

### Quality gates

- Marque o step revisor com `stepKind: quality_gate`.
- O revisor deve retornar JSON quando possível:

```json
{ "status": "approved" | "changes_required", "feedback": "..." }
```

- Em rejeição, configure `allowedNextStepIds` apontando para o step de correção (ex.: Plan).
- `maxRetries` limita loops; após esgotar, o runtime registra bypass e continua — use budget pequeno e intencional.

### Branches paralelos

- Step pai + filhos com `parentId` (via `parallelChildren`).
- Filhos executam **em paralelo** (ordem na UI é só apresentação/composição).
- Use apenas para trabalho **independente** sem conflito de escrita.
- Todos os branches bem-sucedidos devem convergir para **um** destino compatível; destinos divergentes são rejeitados.

### Sub-agencies

- Step com `subAgencyId` delega a uma agency filha.
- A sub-agency executa sua própria sequência e devolve output resumido ao step pai.
- Ciclos de agency são detectados e bloqueados pelo runtime.

## Campos importantes em `StepEntity`

| Campo | Uso |
|-------|-----|
| `agentId` | Executor (nullable se `subAgencyId`) |
| `subAgencyId` | Invoca sub-agency |
| `parentId` | Filho em branch paralela |
| `stepKind` | Semântica de execução |
| `allowedNextStepIds` | Roteamento permitido |
| `maxRetries` | Tentativas / loops de quality gate |
| `executionContext` | Contexto persistido entre tentativas |
| `curationStage` | Pipelines de memória / system behaviors |

**Nota:** não existe coluna `order` — a ordem de apresentação usa `stepKind` + `id`; a **semântica de execução** vem das arestas do grafo (`allowedNextStepIds`, `entryStepId`).

## Lifecycle de task

```
createTask (autoStart !== false por default)
    → ExecuteTaskUseCase
        → carrega agency + versão ativa
        → TaskStepTraversalService percorre grafo
        → GenerateTaskStepMessageUseCase por step
        → QualityGateEvaluator (loops)
        → TaskTerminalService → status completed | failed
```

| Status (`TaskStatus`) | Significado |
|-----------------------|-------------|
| `pending` | Criada, ainda não executando |
| `running` | Em execução |
| `completed` | Terminalização bem-sucedida |
| `failed` | Falha terminal |
| `cancelled` | Cancelada pelo usuário |

**Execução automática:** `createTask` dispara `ExecuteTaskUseCase` quando `autoStart !== false` (default) e não há `dependsOnTaskId`. Use `startTask` apenas para tasks que ficaram `pending` ou foram criadas com `autoStart: false`.

## Comentários e evidência

Durante execução, agentes usam:

- `post_task_comment` — decisões, blockers, validação, links
- `list_task_comments`, `list_past_steps`, `read_past_steps` — contexto histórico

Ver [task-comments.md](task-comments.md).

## Exemplo sequencial

```
Gather Context (normal)
    allowedNextStepIds → [Plan]
Plan (normal)
    allowedNextStepIds → [Implement]
Implement (normal)
    allowedNextStepIds → [Review]
Review (quality_gate)
    allowedNextStepIds → [Plan]   // loop de correção
    maxRetries: 2
Finalizado (final)
```

`entryStepId` → Gather Context.

## Arquivos-chave

- `src/server/shared/constants/step-kind.constants.ts`
- `src/server/lilka/steps/domain/entities/step.entity.ts`
- `src/server/lilka/agencies/domain/entities/agency.entity.ts`
- `src/server/lilka/tasks/domain/use-cases/execute-task.use-case.ts`
- `src/server/lilka/tasks/domain/services/task-step-traversal.service.ts`
- `src/server/lilka/steps/domain/services/agency-final-step.service.ts`
