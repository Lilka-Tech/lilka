# Plano de implementação: workspace Git composto

Status: proposta para implementação

## Objetivo

Permitir que um projeto cuja pasta contém vários repositórios Git tenha a mesma experiência de um projeto de repositório único: execução isolada, aba **Alterações**, comentários de revisão, histórico imutável e promoção segura para os repositórios originais.

A solução não transforma a pasta pai em um repositório e não converte os filhos em submodules. A pasta do projeto continua sendo somente o limite do produto; cada repositório mantém sua origem, branch, histórico e política Git. Lilka cria um **workspace composto**, formado por um worktree de cada repositório, preservando os caminhos relativos originais.

## Estado atual e lacuna

A primeira etapa já reconhece uma pasta com repositórios descendentes. Porém, a execução multi-repo usa a pasta compartilhada e desativa o fluxo de worktree. Como consequência:

- não há isolamento entre tasks ou agentes concorrentes;
- não são criadas `WorkspaceLineage`, `WorkspaceSession`, `TaskRevision` e `ChangeScope`;
- a aba de alterações da task pode aparecer vazia mesmo quando arquivos foram modificados;
- alterações da conversa, comentários por linha, snapshots, revisão e promoção não funcionam;
- uma falha de inspeção pode ser confundida com um projeto single-repo.

O modelo atual tem restrições explícitas de cardinalidade:

| Conceito atual | Restrição | Impacto em multi-repo |
| --- | --- | --- |
| Conversa/task | um `workspaceLineageId` | não representa vários repositórios |
| `WorkspaceLineage` | uma pasta, branch e SHA | precisa existir uma lineage por repositório |
| `TaskRevision` | única por task/tentativa | precisa de uma revisão por repositório na mesma tentativa |
| `ChangeScope` | único por task ou generation run | deve ser o agregado, não um único repositório |
| `ChangeSnapshot` | um diff Git por scope | precisa capturar um snapshot por repositório |
| `FileChangeEntry` | identidade apenas por `path` | precisa incluir identidade do repositório |
| Promoção | fila/lease de uma lineage | precisa coordenar resultados independentes |

## Modelo alvo

### Agregado de workspace

Introduzir `WorkspaceBundleEntity` como dono do workspace lógico da conversa, com projeto, conversa/task raiz, raiz original, raiz composta ativa, status, retenção e coleção ordenada de membros.

Cada `WorkspaceLineageEntity` continua representando exatamente um repositório e recebe `workspaceBundleId`, `repositoryRelativePath` e um identificador estável. Os campos Git atuais permanecem por lineage.

`ConversationEntity` e `TaskEntity` recebem `workspaceBundleId`. O `workspaceLineageId` atual permanece durante a migração para compatibilidade single-repo e depois vira apenas uma referência legada/primária.

### Layout físico

Para cada sessão, Lilka cria uma raiz composta gerenciada e materializa os worktrees nas posições relativas originais:

```text
composite-workspace/
  api/       # worktree do repo api
  web/       # worktree do repo web
  workers/   # worktree do repo workers
  .lilka-workspace.json
```

O cwd entregue ao ACP, shell e ferramentas de arquivo é a raiz composta. As validações de filesystem continuam bloqueando acesso fora dela.

Arquivos da pasta do projeto que não pertencem a um repositório não entram no workspace editável nesta primeira versão. Podem permanecer visíveis no explorador original, mas não são atribuídos, revisados ou promovidos. A UI informa essa regra. Copiar ou criar symlinks produziria alterações sem destino de promoção e enfraqueceria o limite de segurança.

### Descoberta e membresia

- selecionar somente repositórios independentes de nível superior; ao encontrar uma raiz Git, não descer dentro dela;
- tratar submodules como parte do repositório pai, não como membros independentes;
- canonicalizar paths e rejeitar duplicidade/sobreposição ambígua;
- congelar a lista de membros quando a sessão é criada;
- repositório criado durante a sessão entra somente na próxima sessão;
- membro removido ou inacessível deixa o bundle degradado, sem fallback silencioso;
- separar `workspaceKind` (`single_repository`, `multi_repository`, `unavailable`) do resultado/erro de inspeção.

### Revisões e alterações

Introduzir `TaskRevisionSetEntity`, único por `(taskId, executionAttemptId)`, contendo o estado agregado. Cada repositório gera uma `TaskRevisionEntity` filha ligada ao set e à lineage; os índices de revisão passam a incluir `lineageId`.

Manter `ChangeScopeEntity` como dono lógico da task/generation run e criar `ChangeScopeRepositoryEntity` por repositório, contendo bundle, lineage/session, identidade/path relativo, repository/workspace path, branch, base/head, versão, freshness, status e snapshot atual.

`ChangeSnapshotEntity` passa a pertencer ao filho. A captura roda Git separadamente em cada worktree e a API retorna grupos ordenados por repositório, além dos totais agregados.

Cada `FileChangeEntry` recebe `repositoryId`, `repositoryRelativePath`, `path` relativo ao repo e `workspaceRelativePath`. A chave na UI/eventos é `${repositoryId}:${path}`. Comentários por linha e evidências também carregam repository id, revision id, path, lado, linha e hunk. Clientes antigos só assumem o único repositório quando o scope tem exatamente um filho.

### Concorrência e checkpoint inicial

Antes de criar o bundle, Lilka valida todos os membros, captura branch/destino e cria checkpoint seguro por repositório para incluir alterações preexistentes no ponto inicial imutável.

A preparação segue uma saga:

1. descobrir, canonicalizar e ordenar por path;
2. adquirir locks nessa ordem para evitar deadlock;
3. validar todos e criar checkpoints;
4. criar cada worktree na raiz composta;
5. persistir bundle, lineages e sessions em uma transação;
6. em falha, remover somente artefatos criados e limpos; preservar trabalho sujo e marcar degradação.

Tasks descendentes herdam o bundle e os mesmos worktrees, preservando continuidade. Bundles diferentes permanecem isolados.

### Promoção

Não existe promoção atomicamente garantida entre repositórios Git independentes. Um `WorkspaceBundlePromotion` coordena operações idempotentes por repositório. Cada filho registra `pending`, `running`, `promoted`, `conflicted` ou `failed`; o agregado registra `complete`, `partial`, `blocked` ou `failed`.

- usar lease por repository path;
- comparar base/destino e manter o merge commit por repo;
- não desfazer automaticamente um repo promovido quando outro falhar;
- permitir retry apenas nos filhos não promovidos, conferindo ancestry;
- bloquear o repo com comentário pendente; adiamento do bundle bloqueia todos;
- mostrar resultado parcial e ação necessária na UI.

## Impacto por área

| Área | Mudança necessária | Risco principal |
| --- | --- | --- |
| Banco/TypeORM | novas entidades, FKs e índices; backfill single-repo | migração SQLite e snapshots |
| Conversa/task | resolver bundle e várias lineages | falha parcial ao criar worktrees |
| ACP/ferramentas | cwd composto e boundary comum | ferramentas que presumem `.git` na raiz |
| Git status/Code | usar membresia congelada | descoberta dinâmica divergir da sessão |
| Snapshots/diffs | captura/versionamento por filho | custo por quantidade/tamanho de repos |
| Histórico | revision set e grupos por repo | registros legados sem repository id |
| Comentários | endereço repo + arquivo + revisão | comentar arquivo homônimo errado |
| Promoção | orquestração parcial e retry | parcial ser entendido como sucesso total |
| Limpeza | retenção agregada por worktree | apagar worktree sujo após falha |
| API/UI | DTOs versionados e estados degradados | aba habilitada antes de estar pronta |
| Export/import | serializar agregado e filhos | referências quebradas no restore |

## Fases de implementação

### Fase 0 — Contrato e proteção

- registrar ADR do workspace composto, substituindo a execução compartilhada do ADR 0005;
- criar feature flag desligada por padrão;
- definir DTOs versionados, estados e métricas de preparação, snapshot, disco e promoção parcial.

Saída: contrato e fixtures definidos; flag desligada não altera comportamento.

### Fase 1 — Expansão do schema

- adicionar bundle, membership, revision set, scope repository e promotion child;
- adicionar `workspaceBundleId` a conversa/task/trace;
- adaptar export/import;
- fazer backfill: cada lineage existente vira bundle de um membro;
- manter dual-read/write dos campos legados.

Saída: migração idempotente em banco vazio e cópia real; snapshot round-trip preservado.

### Fase 2 — Provisionamento composto

- implementar descoberta congelada e validação de sobreposição;
- implementar saga, locks, checkpoints e rollback conservador;
- montar raiz/manifesto e adaptar resolver, task e limpeza.

Saída: conversas isoladas; preexistentes incluídas; falha no segundo repo não perde trabalho nem deixa estado ativo falso.

### Fase 3 — Boundary de execução

- passar raiz composta para ACP, shell, busca, leitura e escrita;
- revisar comandos que presumem `.git` no cwd;
- reservar manifesto e bloquear escape por realpath/symlink;
- usar membresia da sessão no Git Status.

Saída: agente altera dois repos e não acessa irmãos fora do projeto.

### Fase 4 — Alterações e revisões

- criar scope agregado/filhos na preparação;
- capturar snapshots por repo, inclusive untracked;
- persistir revision set e revisões filhas por tentativa;
- agregar freshness/contagens/falhas sem ocultar filhos incompletos;
- migrar eventos, queries e subscriptions.

Saída: Alterações atribui arquivos de dois repos à mesma task e permanece imutável após mudanças no original.

### Fase 5 — UI e revisão

- agrupar alterações por repo com contagem, filtro e erro local;
- habilitar alterações da conversa somente com bundle pronto;
- incluir repository id nos comentários anexados pelo composer;
- informar arquivos fora de Git e promoção parcial.

Saída: arquivos homônimos têm comentários independentes; UI nunca diz “sem alterações” quando um filho está stale/failed.

### Fase 6 — Promoção e recuperação

- coordenar bundle sobre o promotor por lineage;
- adicionar retry idempotente e reconciliação após crash;
- aplicar feedback por filho/bundle;
- limpar somente após estado terminal de todos os filhos.

Saída: conflito em um repo e sucesso em outro gera `partial`, preserva históricos e permite retry do conflitante.

### Fase 7 — Rollout e contração

- habilitar em fixtures/DEV e depois opt-in por projeto;
- manter fallback compartilhado somente para projetos antigos, com aviso explícito;
- validar crash/disco cheio e métricas;
- tornar composto padrão para novos multi-repo;
- remover dual-write/campos legados apenas em migração posterior.

Saída: sem regressão single-repo, recuperação e rollback testados.

## Estratégia de testes

Testes potencialmente longos devem rodar por `bun run test:bounded -- ...`.

- Unidade: descoberta (siblings, nested, submodule, symlink, indisponível), identidade repo-qualified, agregação de estados, locks e rollback.
- Integração: migração/backfill SQLite, checkpoints, modified/untracked/renamed em repos distintos, comentários homônimos, promoção total/parcial/conflito/retry/crash e limpeza segura.
- E2E: criar projeto multi-repo, executar task em dois repos, revisar/comentar/promover, continuar conversa, testar isolamento paralelo e reiniciar durante preparação/snapshot/promoção.
- Regressão: single-repo, pasta sem Git, projeto `~/`, snapshots antigos e tasks históricas.

## Critérios de aceite

1. Uma task altera qualquer subconjunto dos membros e mostra somente mudanças atribuídas a ela.
2. A conversa mantém continuidade por repo; conversas diferentes não compartilham worktrees.
3. Alterações preexistentes entram no checkpoint inicial e não são perdidas.
4. Arquivo, comentário, snapshot e revisão têm identidade de repo explícita.
5. Promoção parcial nunca aparece como sucesso completo e é retomável.
6. Falha de inspeção nunca cai silenciosamente para single-repo.
7. Arquivos fora de Git são explicitamente fora do escopo de alteração/promoção.
8. Single-repo permanece compatível durante a migração.

## Decisões recomendadas

- manter o limite atual de descoberta inicialmente, mostrando membros ignorados;
- excluir arquivos soltos do workspace editável nesta versão;
- usar promoção parcial explícita, sem rollback distribuído;
- incluir repo adicionado somente na sessão seguinte;
- deixar seleção manual de repos para depois do primeiro rollout.

## Ordem crítica

Schema agregado → provisionamento isolado → boundary ACP/filesystem → snapshots/revisões → UI/comentários → promoção/recovery → rollout.

Habilitar Alterações antes da Fase 4 ou promoção antes da Fase 6 recriaria o estado enganoso que este plano pretende eliminar.
