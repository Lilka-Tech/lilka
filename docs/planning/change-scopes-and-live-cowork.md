# Plano de implementação — Change scopes e estado vivo do Cowork

## Objetivo

Substituir o acoplamento entre conversa, task e Git worktree por um modelo em
que alterações tenham ownership explícito e o Cowork apresente, em tempo real,
o estado consolidado mais recente do projeto.

Regras de produto:

- dentro de uma agência, todas as alterações pertencem à task;
- agentes paralelos da mesma task trabalham juntos sobre o mesmo estado mutável;
- agent, step, attempt e tool call são proveniência da alteração, não owners;
- fora de uma agência, as alterações pertencem ao agent run que as produziu;
- conversa organiza interação e histórico, mas não é owner de alterações;
- Cowork consolida todos os scopes de alteração do projeto e permite filtrar por
  task ou agent run;
- Git worktree é um driver técnico opcional de isolamento e nunca uma entidade
  de produto ou fonte exclusiva do status apresentado ao usuário.

## Problemas a eliminar

1. O runtime cria workspaces por conversa e também mantém o fluxo legado de
   worktree por task, produzindo autoridades concorrentes.
2. O diff da conversa mede um diretório inteiro contra um SHA e não representa
   ownership real.
3. Uma geração direta é persistida como uma task sintética
   `conversation:<conversationId>`, misturando domínios.
4. Agentes paralelos podem produzir commits/revisões separados embora o trabalho
   seja coletivamente da mesma task.
5. O painel depende de polling e pode ficar até dez segundos desatualizado.
6. O filesystem watcher informa paths alterados, mas não correlaciona eventos a
   um scope, execução ou versão de diff.
7. `context.currentPath`, lineage, active worktree e conversation baseline ainda
   podem disputar a resolução do diretório efetivo.
8. Status de execução, mudança, revisão e integração estão combinados em poucos
   campos, fazendo a UI apresentar estados incorretos ou incompletos.
9. Cleanup e promoção estão ligados ao ciclo do worktree, embora histórico,
   revisão e integração tenham ciclos independentes.
10. Comentários de linha podem ficar obsoletos sem uma versão estável do snapshot
    e do diff ao qual foram anexados.

## Modelo de domínio alvo

### ChangeScope

Unidade lógica que possui alterações.

```ts
type ChangeScopeOwner =
  | { kind: 'agency_task'; taskId: string }
  | {
      kind: 'agent_run';
      agentId: string;
      conversationId: string;
      generationRunId: string;
    };

type ChangeScopeStatus =
  | 'preparing'
  | 'active'
  | 'quiescent'
  | 'review_pending'
  | 'integration_pending'
  | 'integrating'
  | 'integrated'
  | 'conflicted'
  | 'failed'
  | 'abandoned';
```

`ChangeScopeEntity` deve persistir:

- `id`, `projectId` e owner discriminado;
- repositório, branch de destino e snapshot base;
- workspace lógico e driver físico atual;
- versão monotônica do estado (`changeVersion`);
- status e motivo de bloqueio;
- timestamps de atividade, quiescência, integração e retenção;
- último snapshot consolidado e revisão integrada.

Invariantes:

- uma task de agência possui no máximo um scope ativo;
- todos os steps, agents, subagents e ACPs da task recebem o mesmo `scopeId` e
  `effectiveWorkspacePath`;
- retry da mesma task continua no scope enquanto ele não for integrado,
  abandonado ou explicitamente reiniciado;
- cada geração fora de agência abre um `agent_run`; o `agentId` é o owner e o
  `generationRunId` fornece idempotência;
- nenhum path enviado pelo cliente escolhe ou substitui o workspace efetivo.

### WorkspaceLease

Representa uso concorrente do workspace do scope, sem transferir ownership.

```ts
type WorkspaceLease = {
  scopeId: string;
  executionId: string;
  agentId: string;
  stepId?: string;
  attemptId: string;
  mode: 'read' | 'write';
  startedAt: Date;
  heartbeatAt: Date;
  releasedAt?: Date;
};
```

Agentes paralelos da mesma task podem manter leases de escrita simultâneos no
mesmo diretório. A aplicação não tentará atribuir bytes a um agente individual
nesse caso; o agente será exibido apenas como proveniência de atividade.

Scopes diferentes nunca compartilham o mesmo diretório mutável. Caso duas tasks
estejam ativas em paralelo, cada task possui seu próprio execution workspace.

### ChangeSnapshot

Snapshot imutável do estado completo de um scope em uma determinada versão:

- `scopeId`, `version`, `baseSha`, `headSha` ou tree SHA;
- manifest de arquivos alterados, removidos, renomeados e não rastreados;
- diff normalizado e hash do diff;
- execução/attempt que provocou a captura;
- validações conhecidas;
- timestamps e referências ao execution journal.

Snapshots substituem a criação de uma `TaskRevision` por agente/step. Dentro da
agência, milestones intermediários podem gerar snapshots, mas a revisão
publicável é sempre da task como um todo.

### ProjectChangeIndex

Read model consolidado usado pelo Cowork. Não possui arquivos e não executa Git;
projeta os scopes do projeto.

Para cada scope deve fornecer:

- owner e label (`Task X` ou nome do agente);
- agentes atualmente ativos;
- arquivos e estatísticas atuais;
- versão, último evento e frescor da reconciliação;
- review/integration status e bloqueadores;
- conflitos com outros scopes ou com o checkout de destino.

## Modelo físico de workspace

Criar uma abstração `ExecutionWorkspaceDriver`:

```ts
interface ExecutionWorkspaceDriver {
  prepare(scope: ChangeScope): Promise<ExecutionWorkspace>;
  snapshot(workspace: ExecutionWorkspace): Promise<ChangeSnapshotInput>;
  integrate(workspace: ExecutionWorkspace, destination: DestinationRef): Promise<IntegrationResult>;
  dispose(workspace: ExecutionWorkspace): Promise<void>;
  recover(scope: ChangeScope): Promise<ExecutionWorkspace | null>;
}
```

Drivers previstos:

1. `GitWorktreeWorkspaceDriver`: primeira implementação e compatibilidade com o
   código existente. Um worktree por scope ativo, nunca por agent/step.
2. `CopyOnWriteWorkspaceDriver`: evolução para clone APFS/reflink quando
   disponível, mantendo metadados Git próprios e evitando proliferação de refs e
   worktrees registrados.
3. `DirectWorkspaceDriver`: permitido somente por política explícita para um
   único scope exclusivo e sem concorrência. Não é o default.

O domínio e a UI não expõem o tipo de driver. Dessa maneira removemos o
worktree da experiência agora e podemos substituir o mecanismo físico depois
sem nova migração de produto.

## Fluxos

### Task de agência

1. Ao criar/iniciar a task, localizar ou criar seu `ChangeScope`.
2. Preparar um único execution workspace para a task.
3. Propagar `scopeId` e path efetivo a todos os steps e agentes.
4. Cada execução abre uma `WorkspaceLease`; paralelos usam o mesmo path.
5. Eventos de filesystem marcam o scope como dirty e incrementam a versão.
6. Uma fila de snapshot por scope coalesce eventos e executa Git fora do hot
   path, sem bloquear escrita dos agentes.
7. Finalização de um step apenas fecha sua lease e registra proveniência.
8. A task só entra em `quiescent` quando não há leases, steps pendentes ou
   operações de snapshot em andamento.
9. A revisão apresenta o snapshot consolidado da task.
10. Feedback reabre a mesma task/scope; nova atividade invalida a contagem de
    integração, mas preserva snapshots anteriores.

### Agente fora de agência

1. Cada geração cria ou retoma um scope `agent_run` idempotente pelo
   `generationRunId`.
2. O agente é o owner; subagentes delegados pela geração permanecem dentro do
   mesmo scope e aparecem apenas como proveniência.
3. Final da geração fecha leases e captura um snapshot imutável.
4. Nova mensagem cria um novo agent run; a UI pode agrupar runs consecutivos do
   mesmo agente/conversa sem misturar ownership no banco.

### Cowork

1. Consultar `ProjectChangeIndex` por `projectId`.
2. Assinar uma stream versionada de eventos do projeto.
3. Mostrar todos os scopes não integrados, ordenados por atividade.
4. Permitir filtros `Todos`, `Tasks`, `Agentes`, `Em execução`, `Revisão` e
   `Conflitos`.
5. Ao selecionar uma task, mostrar o diff consolidado da task, não diffs por
   agente.
6. Ao selecionar um agent run, mostrar somente seu diff.
7. Exibir `reconciliando` quando o watcher detectou mudança posterior ao último
   snapshot Git, evitando apresentar um estado silenciosamente obsoleto.

### Integração

1. Elegibilidade é calculada por scope, nunca por conversa ou agent step.
2. Bloqueadores: lease ativa, task/geração ativa, snapshot pendente, feedback,
   conflito ou destino incompatível.
3. Capturar snapshot final e adquirir lease de integração por
   `repository + destinationBranch`.
4. Integrar com compare-and-swap e merge commit ou política configurada.
5. Persistir resultado antes de limpar o workspace físico.
6. Publicar evento durável e atualizar o índice do Cowork.
7. Em conflito, preservar scope, snapshots e diretório para retry/revisão.

## Captura e consistência em tempo real

Criar `ChangeScopeEventService` com eventos persistidos e sequência monotônica:

```text
scope.preparing
scope.ready
lease.opened
filesystem.changed
snapshot.started
snapshot.completed
snapshot.failed
lease.closed
review.feedback_added
review.feedback_resolved
integration.scheduled
integration.started
integration.completed
integration.conflicted
scope.abandoned
```

Pipeline:

1. watcher publica paths e `observedAt` associados ao `scopeId`;
2. agregador aplica debounce curto e incrementa `changeVersion`;
3. snapshotter calcula status/diff/untracked em fila exclusiva por scope;
4. evento `snapshot.completed(version)` atualiza o read model;
5. tRPC subscription envia deltas com cursor/sequence;
6. reconnect faz replay desde o último cursor;
7. reconciliação periódica compara filesystem, Git e banco e corrige eventos
   perdidos.

Polling permanece temporariamente como fallback de recuperação, não como fonte
primária da atualização.

## Concorrência dentro da mesma task

- agentes compartilham o workspace porque colaboram sobre o mesmo resultado;
- Git mutations (`add`, `commit`, criação de tree/snapshot) são serializadas por
  `scopeId`;
- escrita normal de arquivos não é serializada globalmente;
- o watcher mantém apenas o estado dirty e a proveniência temporal;
- se dois agentes alterarem o mesmo arquivo, a alteração continua pertencendo à
  task e não é tratada como conflito de ownership;
- proteção opcional de path pode alertar quando dois leases escrevem o mesmo
  arquivo simultaneamente, mas não deve impedir colaboração por padrão;
- finalização de um agente nunca faz commit isolado nem avança sozinha o head
  publicável da task;
- snapshot intermediário representa a task inteira naquele instante.

## API e read models

Substituir gradualmente:

- `queryConversationChanges` por `queryProjectChangeIndex` e
  `queryChangeScopeDiff`;
- `queryTaskChanges` passa a ser um adapter que resolve `taskId -> scopeId`;
- `useConversationChanges` por `useProjectChanges` e `useChangeScopeDiff`;
- `revisionId + diffVersion` por `scopeId + snapshotId + changeVersion`;
- `workspaceLineageId` em conversa por vínculo resolvido através do scope,
  mantendo leitura legada durante a migração.

DTO resumido:

```ts
type ProjectChangeIndexResponse = {
  projectId: string;
  sequence: number;
  reconciledAt: string;
  scopes: ChangeScopeSummary[];
};

type ChangeScopeDiffResponse = {
  scopeId: string;
  owner: ChangeScopeOwner;
  changeVersion: number;
  snapshotId: string | null;
  freshness: 'live' | 'reconciling' | 'stale' | 'failed';
  changes: FileChangeEntry[];
};
```

## UX do Cowork e histórico

### Painel de alterações

- cabeçalho global: total de scopes, arquivos, agentes ativos e conflitos;
- agrupamento principal por task ou agent run;
- task mostra agentes ativos como colaboradores, não como owners;
- badge explícito de frescor: `Atualizado`, `Reconciliando` ou `Desatualizado`;
- mudanças entram no painel imediatamente após evento do watcher;
- conteúdo detalhado atualiza quando o snapshot correspondente chega;
- comentários de linha carregam `scopeId`, `snapshotId`, `changeVersion`, path,
  side, line e hunk hash;
- comentário sobre versão antiga permanece visível, mas exige reancoragem antes
  de ser enviado como feedback aplicável.

### Histórico da task

- uma seção `Alterações` consolidada por task;
- timeline mostra quais agentes/steps estiveram ativos em cada período;
- snapshots intermediários ficam disponíveis para diagnóstico;
- revisão, feedback e integração são estados da task scope;
- não mostrar configuração de worktree ou path físico.

### Agente direto

- agrupar por agent run e identificar claramente o agente owner;
- subagentes aparecem em `Atividade`, não criam grupos de alteração próprios;
- troca de agente em nova geração inicia novo owner/scope.

## Migração

### Fase 0 — Contratos e telemetria

- adicionar feature flag `changeScopes` por projeto;
- instrumentar criação/resolução atual de worktrees, diffs e revisões;
- medir worktrees órfãos, divergências de SHA, latência do diff e eventos perdidos;
- congelar novas dependências de UI em `WorkspaceLineageEntity`.

### Fase 1 — Entidades e projeção paralela

- criar tabelas `change_scope`, `workspace_lease`, `change_snapshot` e
  `change_scope_event`;
- criar repositories e `ProjectChangeIndexProjection`;
- mapear tasks existentes para `agency_task` scopes;
- mapear somente novas gerações diretas para `agent_run` inicialmente;
- manter lineage/revision como backend físico legado.

### Fase 2 — Resolver único de scope

- implementar `ChangeScopeResolverService`;
- task/agência resolve pelo `taskId` canônico;
- geração direta resolve por `generationRunId + agentId`;
- integrar mensagens, task traversal, ACP, subagents, terminal, filesystem e
  ferramentas de workspace;
- remover `context.currentPath` como autoridade, mantendo-o apenas no response de
  diagnóstico.

### Fase 3 — Workspace compartilhado por task

- adaptar o driver Git existente para um worktree por scope;
- impedir worktree por step/agent/conversation dentro de agência;
- trocar commits por agente por snapshots serializados da task;
- garantir fan-out, join, retry e feedback no mesmo scope;
- recuperar leases órfãs por heartbeat após restart.

### Fase 4 — Estado vivo e Cowork

- associar watcher ao scope no servidor;
- implementar event stream com replay e reconciliação;
- criar queries do índice do projeto e diff por scope;
- migrar painel, contadores, filtros, estados vazios e erro/frescor;
- manter polling de baixa frequência como fallback durante rollout.

### Fase 5 — Revisão e integração

- migrar comentários para snapshot/versionamento do scope;
- calcular quiescência e promoção por task ou agent run;
- serializar integração por destino;
- preservar conflitos e implementar retry idempotente;
- limpar workspace somente após integração reconciliada e retenção satisfeita.

### Fase 6 — Remoção do modelo antigo

- migrar scopes ainda ativos e arquivar apenas metadados de lineages antigos;
- remover task sintética `conversation:<id>`;
- remover `baselineSha` como fonte de diff;
- remover `useWorktree`, estratégias e completion actions da API/UI pública;
- remover `queryConversationChanges` após consumidores migrarem;
- avaliar e introduzir o driver copy-on-write sem alterar domínio ou UI.

## Estratégia de migração de dados

- task com lineage: criar scope `agency_task`, preservando base/head, revisões e
  worktree ativo;
- conversa de agência ligada a task: apontar para o scope da task, sem scope de
  conversa separado;
- revisão sintética `conversation:<id>`: converter para `agent_run` somente
  quando agent e generation run forem recuperáveis; caso contrário marcar como
  legado sem inventar ownership;
- lineage sem task/conversa válida: manter recuperável e sinalizar para inspeção;
- nenhuma migração remove worktree ou ref; cleanup ocorre em job posterior e
  somente após readback do estado migrado.

## Validação

### Unidade

- resolução discriminada de owner;
- uma task retorna sempre o mesmo scope ativo;
- todos os agentes/steps da task recebem o mesmo path;
- agent runs diferentes não compartilham scope;
- versionamento monotônico, debounce e replay de eventos;
- idempotência de snapshot, integração, recovery e cleanup.

### Integração

- dois agentes paralelos alteram arquivos diferentes na mesma task;
- dois agentes alteram o mesmo arquivo e o resultado permanece único da task;
- um agente termina enquanto outro continua sem commit/promote prematuro;
- duas tasks paralelas do mesmo projeto usam workspaces separados;
- agent direto e task de agência permanecem isolados e aparecem juntos no
  índice do Cowork;
- restart entre watcher, snapshot e persistência recupera o estado correto;
- untracked, rename, delete, binário, symlink e `.gitignore`;
- feedback em snapshot atual e obsoleto;
- conflito de integração preserva todos os artefatos.

### E2E/Electron

- alteração aparece imediatamente no Cowork e passa de `Reconciliando` para
  `Atualizado` após snapshot;
- task mostra um grupo único mesmo com vários agentes paralelos;
- agente direto aparece como owner fora da agência;
- filtros, navegação task/Cowork e retorno preservam seleção e estado;
- finalizar task não apaga alterações antes de integração;
- promoção atualiza o painel sem reload;
- matar e reabrir o app mantém scopes, cursores e status corretos.

Executar testes potencialmente longos com `bun run test:bounded -- <command>` e
verificar processos órfãos ao final.

## Critérios de aceite

1. Uma task de agência possui exatamente um grupo de alterações, mesmo com N
   agentes paralelos.
2. Nenhuma alteração da task é apresentada como pertencente individualmente a
   um agente.
3. Fora de agência, cada alteração é atribuída ao agent run correto.
4. O Cowork mostra todos os scopes ativos do projeto e seu estado mais recente.
5. Uma mudança de arquivo fica visível imediatamente, com frescor honesto até a
   reconciliação Git.
6. Conversas e tasks não criam worktrees adicionais quando já compartilham o
   mesmo scope.
7. Tasks independentes continuam isoladas quando executadas em paralelo.
8. Restart, retry e replay não duplicam scopes, snapshots ou integrações.
9. Comentários nunca são aplicados silenciosamente a um diff diferente.
10. Integração ou cleanup com falha preserva arquivos, snapshots e diagnóstico.
11. Nenhum path físico de worktree é necessário para compreender ou operar a UI.
12. O driver Git pode ser substituído sem alterar entities de task/conversa ou
    contratos do Cowork.

## Ordem recomendada de entrega

1. Domínio de `ChangeScope` e projeção paralela, sem alterar UX.
2. Resolver único e ownership correto para agência/agent run.
3. Workspace compartilhado e snapshots consolidados por task.
4. Stream de mudanças e novo painel do Cowork.
5. Revisão, feedback, integração e recovery por scope.
6. Migração/remoção do modelo conversation-lineage e driver copy-on-write.

O rollout deve avançar por vertical slices testáveis. Cada fase permanece atrás
da feature flag até provar equivalência de arquivos, snapshots e estado visual
contra o fluxo legado em testes de concorrência e restart.

## Estado da implementação — 2026-08-21

Entregue neste corte vertical:

- domínio persistente de `ChangeScope`, `WorkspaceLease`, `ChangeSnapshot` e
  eventos com sequência, idempotência e replay;
- backfill expand-only de tasks de agência e migração incremental do estado de
  feedback;
- um scope e um workspace compartilhados por task, inclusive para branches
  paralelos; leases registram os agentes/steps ativos apenas como proveniência;
- scope independente por geração direta fora de agência;
- watcher com debounce, snapshots imutáveis, versão monotônica e polling de
  reconciliação como fallback;
- índice consolidado por projeto, diff por scope, subscription tRPC e painel
  `Alterações` no Cowork;
- histórico da task e painel do chat resolvendo o owner correto;
- comentários presos a `scopeId + snapshotId + changeVersion`, com rejeição
  server-side quando o diff fica obsoleto;
- feedback e comandos de integração operando pelo scope, com ponte temporária
  para a promoção física baseada em lineage;
- reconciliação de promoções legadas concluídas fora da nova API.

O contrato antigo permanece somente como camada física/compatibilidade durante
o expand-and-contract. Ainda não removidos neste corte:

- `WorkspaceLineageEntity`, revisões e a task sintética `conversation:<id>`;
- `queryConversationChanges` para metadados de promoção de sessões antigas;
- cleanup/retention definitivo e o driver copy-on-write;
- a feature flag de rollout, que deixa de ser necessária para desenvolvimento
  local, mas deve existir antes de distribuir uma migração destrutiva.

Esses itens pertencem à fase de contração. Não alteram o ownership ou a leitura
principal do Cowork, mas impedem declarar a remoção completa do modelo legado.
