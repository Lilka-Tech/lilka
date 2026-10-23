# Lilka análise de consumo e plano de correções

## Consolidação após implementação local — 22/10/2026

A auditoria original abaixo é histórica. As alterações de produto e campanhas locais enumeradas do V36 foram executadas no workspace atual; o plano integral continua qualificado, incluindo a allowlist geral de loopback ausente no H01; consulte o [resultado consolidado](lilka-performance-implementation-results-20261021.md), o [status por task](evidence/lilka-performance-implementation-20261021/implementation/implementation-status.json) e a [proveniência arquivada](evidence/lilka-performance-implementation-20261021/implementation/final-runs-v36/audit-archived-result.json). O aplicativo instalado não foi substituído.

O typecheck global e o CI202/1.147 passaram; as 39 campanhas locais/matriz, dois perfis cold já populados, três modos reais de falha de startup, upgrade, soaks independentes10/30/60min e20 amostras R02 foram executados com fixtures. A extensão adicional recuperou memória/outbox com SIGKILL/evento perdido e replay pela UI com gap/cursores/envelope antigo. A CPU média visível caiu53,38%→1,22% de um núcleo na campanha local, e o footprint somado final caiu932,32→600,80MiB. Startup+244,73ms e primeiro turno ACP completo+146,65ms foram registrados como custos residuais observados; não são TTFT nem prova causal de uma única alteração.

Budgets,journal,replay,cancel/restart,fundos estáticos sem previews e materialização incremental têm prova local. Foreground com owners ativos não foi convertido em idle; a carga de catálogo crescente não prova leak nem ausência dele. Os [achados residuais](evidence/lilka-performance-implementation-20261021/implementation/residual-analysis-v36.json) especificam nova reprodução/medição antes de confirmar novos defeitos. Gates nativos e de produção permanecem explícitos. As observações do app instalado de21/10 abaixo não foram apresentadas como nova medição da instalação pessoal.

## Auditoria original de 21/10/2026 — registro histórico

Data: 21 de outubro de 2026, America/Sao_Paulo. Base: checkout `a2b13ec2f` com alterações locais preexistentes; aplicativo instalado e banco `~/.lilka/lilka.db` inspecionados. As correções abaixo são propostas; nenhuma foi implementada por esta auditoria.

O consumo contínuo mais forte observado vem do trabalho gráfico da tela inicial com `Threads (React Bits)`. O startup também executa leitura global de skills com N+1 sem índice e sincronização integral de pacotes. Durante agentes e times, foram reproduzidos fanout sem admissão, filas sem orçamento agregado e validação ACP que cresce quadraticamente. No frontend, o custo de transformar eventos acontece antes do batching visual e há reprocessamento crescente de texto.

A direção definida pelo usuário é usar **fundos estáticos ou comprovadamente baratos e remover as pré-visualizações de fundos**. A opção recomendada é estática; animação não deve permanecer apenas por ter speed/opacity menores.

## Escopo e qualidade das evidências

- **Medido no app:** abertura do aplicativo instalado, CPU/RSS/footprint por processo, amostras nativas, ocultar/restaurar janela e leitura do fundo ativo.
- **Reproduzido isolado:** classes/funções reais com dependências mock ou fixtures locais. Demonstra mecanismo, concorrência, filas e escala; não representa latência de modelos externos.
- **Código confirmado:** caminho rastreado em código. Os caminhos de skills, memórias e lifecycle ACP também foram encontrados semanticamente no bundle instalado. Isso não declara igualdade de todo o checkout com o build instalado.
- **Risco condicionado:** mecanismo existe, mas não esteve ativo ou teve baixo volume no cenário real.
- **Decisão de produto:** simplificação solicitada, sem inventar defeito ou consumo medido.

Não foram feitas chamadas a modelos/serviços externos, escrita no banco real ou mudanças de preferências nesta etapa. Ensaios usam mocks, banco em memória e processos de fixture exclusivos. O banco real foi lido em modo `ro`. Não houve medição de temperatura, rotação de ventoinhas, potência ou uso percentual da GPU. O teste de ocultar/restaurar isola visibilidade/composição da janela, não exclusivamente o shader.

## Resultados observados

| Cenário | Resultado | Interpretação |
| --- | --- | --- |
| App instalado, startup | 21,58 s até ready; backend ~98–141% CPU; pico RSS 1,46 GiB | Pico transitório relevante; ~100% corresponde a um núcleo lógico ocupado |
| Footprint físico backend | Máximo ~660 MiB; amostra após estabilizar ~340 MiB | RSS não equivale a memória física exclusiva nem permite somar toda memória compartilhada |
| Projects visível e parado | Processo gráfico ~80–137% CPU; renderer ~6–10% | Trabalho contínuo sem prompt/agente rodando |
| App oculto → restaurado | Gráfico/renderer 0% → gráfico 123,9%, renderer 9,8% | Evidência forte de custo da superfície visual |
| Skills reais | 1.028 skills, 8.056 arquivos, 45,1 milhões de caracteres | Carregamento global e N+1 relevantes neste dataset |
| SQL equivalente read-only | 1.028 SELECTs 33,412 s; SELECT único 0,195 s | Uma amostra; ordem/cache influenciam; não é ganho medido do app inteiro |
| Fanout do líder | 40 spawns → pico 40 workers | Depth/steps não limitam largura |
| Consumidor de time pausado | 4.000 eventos produzidos; ≥4,09 MB payload na fila | Backlog reproduzido; drain terminou sem workers pendentes |
| Validação ACP por round | 13 / 88 / 928 / 5.200 operações para 1 / 4 / 16 / 40 workers | Operações mock de repositório/hidratação, não queries SQL medidas |
| Replay local | 50 mil eventos preservados; heap ~25,03 MiB versus base ~5,17 MiB | Sem teto por bytes; sintético, não prova leak |
| Journal bloqueado | 2.000 tool results de 4 KiB aceitos; +8,94 MiB heap | Teto por lote não limita fila total; 2.000 lotes drenaram depois |
| Reducer de texto | 20 mil deltas: 454,5 ms sem think; 3.057,3 ms com bloco think fechado | Reprocessamento crescente em Bun, não frame time Electron |
| Parser repetido de tools | 100 tools × 200 eventos × 2 mapas: 816,7 ms | Custo isolado anterior ao batching visual |
| Scheduler visual | 10 mil schedules → 1 commit | Proteção funciona; não evita preparo caro anterior |
| ACP ignorando SIGTERM | killed=true, processo ainda vivo; segundo kill ineficaz | Falha comprovada em fixture; encerrada e saída confirmada com SIGKILL exclusivo |

A máquina já tinha uma VM em ~100% CPU e ~9,2 GiB RSS, além do Python Qwen em ~100% CPU, antes de abrir o Lilka. São contribuintes independentes de carga. Swap usado era ~5 GiB, um estado acumulado que não prova thrashing causado pelo Lilka. `pmset -g therm` não registrou warning térmico; isso não mede temperatura nem exclui aceleração de ventoinhas.

## Mapa do custo durante execução

```text
Envio ou abertura da conversa
  → [ACP] warm primary + standby, ou [modelo] preparação/contexto
  → leitura de histórico, skills/capabilities e montagem de prompt
  → chamada ao executor/provider
  → líder pode iniciar muitos workers; cada worker prepara seu contexto
  → streams de workers → canal de eventos → agregação/replay em RAM
  → journal → fila de lotes → fila SQLite compartilhada
  → transporte → reducer frontend → snapshot/parsing → scheduler → React/Markdown
  → conclusão → persistência → histórico UI + janela de replay até limpeza
```

O limite precisa atravessar essas camadas. Limitar apenas React commits não limita parsing; limitar lote SQLite não limita backlog; limitar profundidade não limita filhos; expirar sessões sem heartbeat não libera chats ociosos com heartbeat contínuo. Admitir mais workers pode aumentar contenção e latência de todos, mesmo que o provedor seja remoto.

## Inventário de problemas e correções

P1 significa alta prioridade para consumo/estabilidade ou lacuna de medição; P2 significa custo secundário/condicionado ou melhoria de escala. As prioridades não indicam exploit ou incidente em produção.

| ID | Prioridade | Área | Evidência | Problema |
| --- | --- | --- | --- | --- |
| [PERF-01](#perf-01) | P1 | Fundos | Medido no app | Threads mantém trabalho gráfico contínuo em repouso |
| [PERF-02](#perf-02) | P1 | Fundos | Decisão de produto | Remover pré-visualizações de fundos |
| [PERF-03](#perf-03) | P1 | Startup e dados | Reproduzido e código | N+1 de arquivos de skills sem índice na FK |
| [PERF-04](#perf-04) | P1 | Startup e dados | Código confirmado | Filtro de projeto acontece depois de carregar skills globais |
| [PERF-05](#perf-05) | P1 | Startup e dados | Código e logs | Bootstrap sincroniza todas as skills em toda abertura |
| [PERF-06](#perf-06) | P2 | Startup e dados | Código confirmado | Reconciliação de memórias duplicada a cada 5 segundos |
| [PERF-07](#perf-07) | P2 | Frontend idle | Código confirmado | Polling do chat continua vazio, ocioso e oculto |
| [PERF-08](#perf-08) | P2 | Frontend startup | Código confirmado | Monaco é montado mesmo com editor oculto |
| [PERF-09](#perf-09) | P2 | Frontend memória | Código confirmado | Abas do Work Browser permanecem montadas |
| [PERF-10](#perf-10) | P2 | Frontend startup | Código confirmado | Prefetch antecipa várias áreas e módulos pesados |
| [PERF-11](#perf-11) | P2 | Filesystem | Risco por código | Watcher pode percorrer dependências e artefatos |
| [PERF-12](#perf-12) | P2 | Desktop | Risco condicionado | Captura de histórico enumera thumbnails antes de selecionar a superfície |
| [PERF-13](#perf-13) | P1 | Agentes e times | Reproduzido isolado | Líder inicia workers sem admissão global ou por time |
| [PERF-14](#perf-14) | P1 | Agentes e times | Reproduzido isolado | Canal de eventos permite produtores ultrapassarem o consumidor |
| [PERF-15](#perf-15) | P1 | ACP e times | Reproduzido isolado | Cada worker revalida todo o time periodicamente |
| [PERF-16](#perf-16) | P1 | Agentes e memória | Reproduzido isolado | Replay guarda todos os eventos do run em RAM |
| [PERF-17](#perf-17) | P1 | Journal e SQLite | Reproduzido isolado | Tamanho do lote não limita fila de persistência |
| [PERF-18](#perf-18) | P1 | Frontend streaming | Código e microbenchmark | Snapshot e parsing caros acontecem antes do batching visual |
| [PERF-19](#perf-19) | P1 | Frontend streaming | Reproduzido isolado | Marcador think faz reprocessar todo o texto acumulado |
| [PERF-20](#perf-20) | P2 | Frontend streaming | Código confirmado | Markdown e chaves de tools ainda repetem trabalho acumulado |
| [PERF-21](#perf-21) | P2 | Frontend memória | Código confirmado | Histórico inteiro é renderizado sem janela de viewport |
| [PERF-22](#perf-22) | P2 | Frontend memória | Risco por código | Transcript e detalhes de filhos ficam residentes durante a execução |
| [PERF-23](#perf-23) | P2 | Frontend tasks | Código confirmado | Observadores de tasks atualizam estado por evento |
| [PERF-24](#perf-24) | P1 | ACP processos | Código e logs | Abrir conversa pode aquecer primary e standby sem prompt |
| [PERF-25](#perf-25) | P1 | ACP memória | Código confirmado | stderr cresce sem teto por conexão |
| [PERF-26](#perf-26) | P1 | ACP processos | Reproduzido isolado | kill marca sinal enviado como se processo tivesse terminado |
| [PERF-27](#perf-27) | P2 | ACP inicialização | Código e logs | Retry, fallback e standby podem amplificar lançamentos |
| [PERF-28](#perf-28) | P2 | Agentes e dados | Código confirmado | Geração carrega histórico completo antes de limitar contexto |
| [PERF-29](#perf-29) | P2 | Agentes e times | Código confirmado | Contexto de diálogo e plano inteiro crescem com o time |
| [PERF-30](#perf-30) | P1 | Medição e observabilidade | Falha reproduzida | Macrobenchmark existente não inicializa com dependências atuais |

<a id="perf-01"></a>

### PERF-01 Threads mantém trabalho gráfico contínuo em repouso

**P1 · Fundos · Medido no app**

**Evidência:** O banco real seleciona rb-threads. Na lista de projetos, o processo gráfico usou aproximadamente 80–137% CPU; ocultar a janela levou gráfico/renderer a 0%, e restaurar levou o gráfico a 123,9%. Sample contém chamadas Metal/AGX. O shader percorre 40 linhas com duas funções Perlin por linha/pixel a cada frame, sem cap de FPS visível.

**Impacto:** CPU, trabalho gráfico, energia e aquecimento contínuos sem atividade útil. Speed/opacity não limitam o número de frames nem o cálculo do shader. O teste de visibilidade sustenta a atribuição, mas não isola exclusivamente o shader de toda composição da janela.

**Correção recomendada:** Usar fundo estático como padrão: sólido, gradiente estático, dots, grid ou lines. Substituir os presets WebGL caros por equivalentes estáticos. Animação só permanece se demonstrar orçamento baixo; pausar em idle, hidden e janela ocluída, limitar FPS e resolução, sem shader procedural pesado.

**Validação de aceite:** Comparar a mesma janela/tamanho/monitor com fundo estático versus atual por 60 s, em 3 repetições. Meta proposta: mediana de CPU do processo gráfico ≤2% e nenhum ciclo decorativo contínuo no modo estático. Medir também footprint e frame time; metas ainda não validadas.

**Fontes:** [src/client/lilka/components/react-bits/Threads/Threads.tsx:36](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/components/react-bits/Threads/Threads.tsx:36); [src/client/lilka/components/react-bits/Threads/Threads.tsx:108](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/components/react-bits/Threads/Threads.tsx:108); [src/client/lilka/components/react-bits/Threads/Threads.tsx:223](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/components/react-bits/Threads/Threads.tsx:223); [src/client/lilka/features/appearance/backgrounds/ReactBitsBackground.tsx:149](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/appearance/backgrounds/ReactBitsBackground.tsx:149).

<a id="perf-02"></a>

### PERF-02 Remover pré-visualizações de fundos

**P1 · Fundos · Decisão de produto**

**Evidência:** O catálogo já usa miniaturas estáticas nos presets caros; não há evidência de um WebGL vivo por cartão. O preview de leitura ainda monta gradient-flow animado e amostras de chat/tools.

**Impacto:** Preview animado acrescenta trabalho ao configurar aparência. A remoção das miniaturas estáticas é a simplificação solicitada, não uma causa de CPU comprovada.

**Correção recomendada:** Remover BackgroundPreview/iconNode dos cartões de fundos e a superfície de preview de leitura que renderiza fundo. Manter nome, descrição e controles de seleção/aplicação. Não ampliar automaticamente para previews estáticos de temas, ícones ou explorador.

**Validação de aceite:** Na configuração de fundos, nenhuma instância de BackgroundCanvas, canvas WebGL ou loop de animação de preview. Seleção, aplicar, cancelar e acessibilidade continuam funcionando.

**Fontes:** [src/client/lilka/features/console/views/AppearanceView/BackgroundManager.tsx:133](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AppearanceView/BackgroundManager.tsx:133); [src/client/lilka/features/console/views/AppearanceView/BackgroundManager.tsx:175](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AppearanceView/BackgroundManager.tsx:175); [src/client/lilka/features/console/views/AppearanceView/ConversationReadabilityManager.tsx:35](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/AppearanceView/ConversationReadabilityManager.tsx:35).

<a id="perf-03"></a>

### PERF-03 N+1 de arquivos de skills sem índice na FK

**P1 · Startup e dados · Reproduzido e código**

**Evidência:** 1.028 skills e 8.056 arquivos/45.119.058 caracteres. hydrateFilesForMany usa Promise.all de uma consulta por skill. PRAGMA mostra só índice PK; EXPLAIN confirmou SCAN skill_file_entity. SQL equivalente read-only: 33,412 s com 1.028 consultas, 0,195 s com consulta única. Sample do startup mostra mutex SQLite e páginas overflow. Caminho também existe no bundle instalado.

**Impacto:** CPU/I/O e alocações transitórias no startup. No app: 21,58 s até pronto, backend perto de um núcleo e RSS de até 1,46 GiB; footprint físico máximo ~660 MiB. SQL isolado não é benchmark completo do app e não prevê ganho de 171x nele.

**Correção recomendada:** Adicionar migração idempotente de índice em skillId. Hidratar arquivos em lote, agrupando por skill e dividindo listas conforme limites SQLite, com concorrência limitada. Evitar join de conteúdo que multiplique linhas por outras relações.

**Validação de aceite:** EXPLAIN usa índice para busca por skillId. Query count limitado por lote, sem uma query por skill; comparar startup e memória com o mesmo banco de 1.028 skills. Validar skills sem arquivos, caminhos inválidos, grupos e ownership.

**Fontes:** [src/server/lilka/skills/outbound/adapters/skill.repository.adapter.ts:23](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/adapters/skill.repository.adapter.ts:23); [src/server/lilka/skills/outbound/adapters/skill.repository.adapter.ts:28](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/adapters/skill.repository.adapter.ts:28); [src/server/lilka/skills/outbound/adapters/skill.repository.adapter.ts:32](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/adapters/skill.repository.adapter.ts:32).

<a id="perf-04"></a>

### PERF-04 Filtro de projeto acontece depois de carregar skills globais

**P1 · Startup e dados · Código confirmado**

**Evidência:** QuerySkillsUseCase chama findAll antes de filtrar projeto. O carregamento inclui arquivos/conteúdo; portanto chamadas nesse caminho podem pagar novamente o custo global. O catálogo paginado possui caminhos próprios: não atribuir este defeito a toda chamada de catálogo.

**Impacto:** Projetos pequenos podem carregar conteúdo de todos os projetos, aumentando latência e heap desnecessariamente.

**Correção recomendada:** Aplicar scope, ownership, filtros e paginação no SQL. Separar DTO de metadados da leitura dos arquivos; carregar conteúdo somente por IDs efetivamente solicitados. Preservar as regras de compartilhamento.

**Validação de aceite:** Uma consulta de projeto não hidrata conteúdo de outros projetos. Testar recursos locais, compartilhados, órfãos e catálogo incremental; registrar bytes e número de queries.

**Fontes:** [src/server/lilka/skills/domain/use-cases/query-skills.use-case.ts:32](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/domain/use-cases/query-skills.use-case.ts:32); [src/server/lilka/skills/outbound/adapters/skill.repository.adapter.ts:57](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/adapters/skill.repository.adapter.ts:57).

<a id="perf-05"></a>

### PERF-05 Bootstrap sincroniza todas as skills em toda abertura

**P1 · Startup e dados · Código e logs**

**Evidência:** SkillsRegistry obtém todas as skills e sincroniza os pacotes com até oito workers. reuseIdentical evita regravar parte dos arquivos, mas exige leitura/comparação de cada pacote. Logs posicionam esse trabalho no final do startup.

**Impacto:** A aplicação repete trabalho proporcional ao acervo mesmo sem alterações. Resolver o N+1 reduz uma parte, mas não elimina o custo do filesystem.

**Correção recomendada:** Usar manifesto/revisão de pacote para sincronização incremental; migrar com marcador durável e revalidar somente pacotes modificados ou ausentes. Tornar o fluxo cancelável sem deixar pacote parcialmente publicado. Manter SQLite como autoridade e preservar recuperação após mudança de diretório.

**Validação de aceite:** Segunda abertura sem mudanças não lê/compara o conteúdo de todos os 8.056 arquivos. Testar pacote removido/corrompido, novo arquivo, troca de storage root e interrupção durante materialização.

**Fontes:** [src/server/lilka/skills/outbound/adapters/skill.registry.ts:17](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/adapters/skill.registry.ts:17); [src/server/lilka/skills/outbound/adapters/skill-filesystem.adapter.ts:66](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/skills/outbound/adapters/skill-filesystem.adapter.ts:66).

<a id="perf-06"></a>

### PERF-06 Reconciliação de memórias duplicada a cada 5 segundos

**P2 · Startup e dados · Código confirmado**

**Evidência:** O worker chama migration e reconcile; para scope já ativado migration também chama reconcile. Cada passagem lê Markdown/registros e tenta atualizar checkpoint/outbox mesmo idênticos. Bundle instalado contém o mesmo caminho. Dataset atual: 55 memórias, ~113 KB; custo secundário neste cenário.

**Impacto:** I/O, consultas e escrita evitáveis em idle; escala com quantidade de scopes e arquivos.

**Correção recomendada:** Executar reconcile uma única vez por scope/ciclo; usar revisão/dirty flag e backoff quando estável. Evitar transações para checkpoint idêntico. Preservar reconciliação periódica de segurança e detecção de mudanças externas.

**Validação de aceite:** Scope inalterado não gera duas varreduras nem transações de atualização sem mudança. Mudança externa, delete, outbox pendente e recuperação continuam convergindo.

**Fontes:** [src/server/lilka/memories/domain/services/native-memory-sync-worker.service.ts:68](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/memories/domain/services/native-memory-sync-worker.service.ts:68); [src/server/lilka/memories/domain/services/native-memory-migration.service.ts:159](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/memories/domain/services/native-memory-migration.service.ts:159); [src/server/lilka/memories/domain/services/native-memory-projection.service.ts:121](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/memories/domain/services/native-memory-projection.service.ts:121); [src/server/lilka/memories/domain/services/native-memory-projection.service.ts:192](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/memories/domain/services/native-memory-projection.service.ts:192).

<a id="perf-07"></a>

### PERF-07 Polling do chat continua vazio, ocioso e oculto

**P2 · Frontend idle · Código confirmado**

**Evidência:** ChatPage consulta gerações dos IDs a cada 1,5 s e cria um novo Set em cada resposta. Cerca de 40 consultas/min por montagem. Sem guard de document.hidden/lista vazia. No ramo sem projectScope uma nova lista também pode reiniciar o efeito; Work com projeto usa array memoizado.

**Impacto:** Requisições, alocações e renders evitáveis; multiplicação por superfícies montadas.

**Correção recomendada:** Compartilhar estado de gerações via eventos; evitar consulta vazia, comparar conteúdo antes de setState e aplicar backoff/pausa quando oculto. Manter retomada e reconciliação ao voltar ao foco.

**Validação de aceite:** Zero polling para lista vazia; sem render quando o conjunto não mudou; parar/retomar corretamente ao ocultar, trocar projeto e reconectar.

**Fontes:** [src/client/lilka/features/chat/ChatPage.tsx:563](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/chat/ChatPage.tsx:563); [src/client/lilka/features/chat/ChatPage.tsx:595](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/chat/ChatPage.tsx:595).

<a id="perf-08"></a>

### PERF-08 Monaco é montado mesmo com editor oculto

**P2 · Frontend startup · Código confirmado**

**Evidência:** WorkspaceFilesPanel inicia em conversations, mas monta CodeEditorArea escondido por CSS. useMonacoEditor cria editor com automaticLayout e o componente restaura arquivo/modelo sem flag de visibilidade.

**Impacto:** Paga editor, módulos e restauração antes de usar a área de código. Refere-se à abertura do workspace, não explica isoladamente a tela Projects.

**Correção recomendada:** Lazy import e montagem no primeiro uso real do editor. Após uso, definir retenção explícita; suspender observers de layout invisíveis e descartar modelos sem consumidores conforme orçamento.

**Validação de aceite:** Abrir conversas não cria editor/modelo Monaco. Primeiro uso restaura arquivo corretamente; alternâncias preservam edição, undo e subscriptions sem duplicação.

**Fontes:** [src/client/lilka/features/projects/views/WorkspaceFilesPanel.tsx:323](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/projects/views/WorkspaceFilesPanel.tsx:323); [src/client/lilka/features/code/hooks/useMonacoEditor.ts:191](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/code/hooks/useMonacoEditor.ts:191); [src/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.tsx:285](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.tsx:285).

<a id="perf-09"></a>

### PERF-09 Abas do Work Browser permanecem montadas

**P2 · Frontend memória · Código confirmado**

**Evidência:** A primeira exibição do browser monta as abas restauradas. Abas inativas recebem display:none, sem política de suspensão/descarte. O browser não é iniciado automaticamente na tela Projects.

**Impacto:** Memória e eventual atividade das páginas persistem após mudar de aba ou painel. O custo depende das páginas e não foi medido com navegação real nesta auditoria.

**Correção recomendada:** Montar a aba ativa primeiro; usar política explícita de limite e descarte de guests inativos. Preservar URL/estado restaurável e excepcionar páginas com sessão ativa, download ou trabalho que o usuário precise manter.

**Validação de aceite:** Ensaio com várias páginas locais: contar processos, footprint, atividade de aba oculta e restauração. Garantir que descarte não perde formulários/trabalho sem aviso.

**Fontes:** [src/client/lilka/features/projects/views/browser/WorkBrowserPanel.tsx:457](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/projects/views/browser/WorkBrowserPanel.tsx:457); [src/client/lilka/features/projects/views/browser/WorkBrowserTabWebview.tsx:18](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/projects/views/browser/WorkBrowserTabWebview.tsx:18).

<a id="perf-10"></a>

### PERF-10 Prefetch antecipa várias áreas e módulos pesados

**P2 · Frontend startup · Código confirmado**

**Evidência:** Projects agenda imports de Workspace, Work, Harness e Console juntos em idle. Work tem imports de editor/Monaco. Prefetch de módulo não equivale a montar editor, mas faz download local/parse/evaluation e retenção de módulos.

**Impacto:** Troca parte da latência de navegação por trabalho de startup, mesmo para áreas que não serão usadas.

**Correção recomendada:** Prefetch por intenção ou orçamento, escalonado e cancelável. Manter os módulos pesados em chunks realmente lazy. Medir abertura e primeira navegação para não transferir o problema.

**Validação de aceite:** Comparar CPU/long tasks/módulos carregados e p95 de primeira navegação, com e sem prefetch. Evitar regressão apenas deslocada para o primeiro clique.

**Fontes:** [src/client/lilka/layouts/AppShell/AppShell.tsx:219](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/layouts/AppShell/AppShell.tsx:219); [src/client/lilka/lib/routePrefetch.ts:110](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/lib/routePrefetch.ts:110).

<a id="perf-11"></a>

### PERF-11 Watcher pode percorrer dependências e artefatos

**P2 · Filesystem · Risco por código**

**Evidência:** O adapter persistente ignora dotdirs, mas não exclui node_modules/dist/build nem limita depth. Pattern é aplicado após receber evento. Banco atual tem zero watchers persistidos.

**Impacto:** Possível alto custo de cadastro/eventos quando um watcher é habilitado sobre repositório grande. Não causou o startup medido.

**Correção recomendada:** Aplicar exclusões e escopo antes do watcher recursivo; agrupar roots, deduplicar eventos e limitar bursts. Tornar opt-in os diretórios que normalmente são ignorados quando o usuário precisar observá-los.

**Validação de aceite:** Fixture com dependency tree e burst: comparar tempo de readiness, handles, CPU e eventos. Arquivo relevante continua detectado; ignorados não geram trabalho downstream.

**Fontes:** [src/server/lilka/filesystem-watcher/outbound/adapters/chokidar-persistent-watch.adapter.ts:46](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/filesystem-watcher/outbound/adapters/chokidar-persistent-watch.adapter.ts:46).

<a id="perf-12"></a>

### PERF-12 Captura de histórico enumera thumbnails antes de selecionar a superfície

**P2 · Desktop · Risco condicionado**

**Evidência:** Quando consentimento/superfície/intervalo permitem captura, getSources pede thumbnails 1600×1000 de todas as superfícies da categoria, seleciona uma e também lê árvore de acessibilidade depth 8. Busy guard impede sobreposição.

**Impacto:** Pode gerar custo periódico de CPU/gráficos/memória quando habilitado. Não há captura irrestrita nem atribuição medida a este componente.

**Correção recomendada:** Selecionar superfície com o mínimo de trabalho, reduzir resolução/frequência conforme mudança e reutilizar frame quando possível. Pausar quando não houver superfície relevante. Preservar consentimento e qualidade mínima da evidência.

**Validação de aceite:** Ensaio com uma e várias janelas consentidas: bytes/tempo por captura, contagem de thumbnails e zero capturas fora dos gates.

**Fontes:** [src/client/lilka/electron/history-observer.ts:303](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/electron/history-observer.ts:303); [src/client/lilka/electron/history-observer.ts:379](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/electron/history-observer.ts:379).

<a id="perf-13"></a>

### PERF-13 Líder inicia workers sem admissão global ou por time

**P1 · Agentes e times · Reproduzido isolado**

**Evidência:** O método real runLeaderCoordination, com streams mock, iniciou 40 workers simultâneos após 40 spawn tool calls numa resposta. O Set acompanha execução, mas não é um semaphore. Depth 3 e steps 8 não limitam largura de um step.

**Impacto:** Multiplica processos/modelos, contextos, tools, SQLite e streams. Times simultâneos agravam o consumo. Nenhum provider real foi acionado para quantificar sua CPU/custo.

**Correção recomendada:** Criar admissão compartilhada por desktop e limites por time/provider, fila cancelável, teto de filhos e orçamento de execução. Separar slots de trabalho executável dos pais suspensos aguardando filhos para evitar deadlock. Expor limite e estado de fila ao usuário.

**Validação de aceite:** Provas com 1/4/16/40 spawns, dois times e aninhamento: simultaneidade nunca ultrapassa limite; cancelamento remove fila; pais suspensos não bloqueiam filhos; justiça entre projetos e conclusão sem deadlock.

**Fontes:** [src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:701](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:701); [src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:786](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:786).

<a id="perf-14"></a>

### PERF-14 Canal de eventos permite produtores ultrapassarem o consumidor

**P1 · Agentes e times · Reproduzido isolado**

**Evidência:** AsyncEventChannel usa push sem teto de bytes/eventos, e drivers continuam consumindo streams. Com consumidor pausado após 1 evento, 40 workers produziram 4.000 eventos; payload enfileirado ≥4.094.976 bytes. Após drenar, zero workers/perguntas pendentes.

**Impacto:** Consumidor lento ou UI desconectada acumula RAM. Array.shift também adiciona trabalho quando o backlog cresce. O ensaio mostrou backlog, não leak residual.

**Correção recomendada:** Fila limitada por bytes com produtores aguardando capacidade; coalescer deltas preservando ordenação e eventos semânticos. Para geração independente da UI, persistir e expor cursor/replay paginado. Definir tratamento de consumidor desconectado.

**Validação de aceite:** Consumidor pausado não deixa heap/fila crescer além do orçamento. Sem perda de tool calls, terminal/cancelamento ou ordem. Retomada com cursor sem duplicação e produtores desbloqueados no cancelamento.

**Fontes:** [src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:58](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:58); [src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:925](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:925).

<a id="perf-15"></a>

### PERF-15 Cada worker revalida todo o time periodicamente

**P1 · ACP e times · Reproduzido isolado**

**Evidência:** waitForWorker chama validate(plan) e depois espera 500 ms. validate percorre líder e todos workers, consultando configurações, ownership, grants e hidratações. Round simulado com método real: 1 worker=13 operações; 4=88; 16=928; 40=5.200. São chamadas mock de repositório/settings/hidratação, não contagem SQL real.

**Impacto:** Custo O(W²) por rodada e competição no banco. 500 ms é espera depois da validação, portanto não equivale a exatamente duas rodadas por segundo.

**Correção recomendada:** Compartilhar validação estrutural por time/versão e observar receipts por eventos; invalidar imediatamente quando owner/grants/definição mudarem. Validar novamente no ponto de execução. Não usar cache que enfraqueça autorização.

**Validação de aceite:** Contagem por rodada cresce aproximadamente linearmente com workers. Mudança de grant/owner invalida cache e impede próxima ação; latência de autorização e receipt permanece correta.

**Fontes:** [src/server/lilka/messages/domain/services/acp-team-coordinator.service.ts:62](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/acp-team-coordinator.service.ts:62); [src/server/lilka/messages/domain/services/acp-team-coordinator.service.ts:148](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/acp-team-coordinator.service.ts:148).

<a id="perf-16"></a>

### PERF-16 Replay guarda todos os eventos do run em RAM

**P1 · Agentes e memória · Reproduzido isolado**

**Evidência:** publishChunk sempre acrescenta em run.events. TTL 5 min e teto 200 só abrangem runs terminados, com limpeza a cada minuto. Método real reteve todos os 50 mil eventos; heap ~5,17→25,03 MiB. Ensaio de 8 runs×10 mil eventos reteve 80 mil eventos, heap ~50,48 MiB. Strings sintéticas de 128 caracteres; não equivalem a tools reais. 250 runs completos ficaram 200 após prune.

**Impacto:** Runs longos ou muitos runs ativos não têm teto de bytes. Replay e event iterator também podem manter referências. RSS após limpeza não prova leak; heap caiu e allocator/GC retêm memória.

**Correção recomendada:** Replay durável com cursor/índice, janela recente em memória limitada por bytes e coalescência de deltas. Limitar orçamento ativo global. Preservar reconexão e separação entre observador e geração.

**Validação de aceite:** Long stream e múltiplos runs atingem platô de RAM; replay completo vem paginado do journal. Reconectar sem lacuna/duplicação; desligar observador não cancela geração intencionalmente.

**Fontes:** [src/server/lilka/messages/domain/services/conversation-generation-run.service.ts:187](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/conversation-generation-run.service.ts:187); [src/server/lilka/messages/domain/services/conversation-generation-run.service.ts:229](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/conversation-generation-run.service.ts:229); [src/server/lilka/messages/domain/services/conversation-generation-run.service.ts:559](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/conversation-generation-run.service.ts:559); [src/server/lilka/messages/domain/services/conversation-generation-run.service.ts:838](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/conversation-generation-run.service.ts:838).

<a id="perf-17"></a>

### PERF-17 Tamanho do lote não limita fila de persistência

**P1 · Journal e SQLite · Reproduzido isolado**

**Evidência:** JournalPartBuffer limita lote a 16 parts/64 KiB, mas encadeia flushes em Promise sem orçamento agregado. Com appendPartBatch bloqueado, 2.000 tool-result de 4 KiB foram aceitos; só um lote iniciou, zero completaram e heap cresceu ~8,94 MiB. Após liberar, os 2.000 lotes terminaram. Texto comum de 10 mil deltas produziu 625 lotes no ensaio.

**Impacto:** Quando SQLite fica lento, o produtor continua acumulando payloads/closures. O ganho de fluidez visual transfere pressão para RAM e pode atrasar finalização durável.

**Correção recomendada:** Medir backlog em bytes/idade e limitar fila total. Usar spool durável/batching apropriado e backpressure acima do teto, mantendo canal visual coalescido. Não voltar a bloquear cada token indiscriminadamente nem descartar evidência.

**Validação de aceite:** Escritor bloqueado/lento mantém backlog limitado e observável; erro de persistência chega ao resultado final. Drain e cancelamento terminam; texto, tool boundaries e recuperação permanecem íntegros.

**Fontes:** [src/server/lilka/execution-traces/application/services/journal-part-buffer.ts:6](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/execution-traces/application/services/journal-part-buffer.ts:6); [src/server/lilka/execution-traces/application/services/journal-part-buffer.ts:101](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/execution-traces/application/services/journal-part-buffer.ts:101).

<a id="perf-18"></a>

### PERF-18 Snapshot e parsing caros acontecem antes do batching visual

**P1 · Frontend streaming · Código e microbenchmark**

**Evidência:** Cada publish mapeia todos toolCalls e parts; toAgentToolCall reparsa output JSON para extrair erro mesmo sem mudança, podendo fazê-lo duas vezes por tool. Isolado: 100 tools com JSON de ~100 KB, 200 eventos×2 mapas=40 mil parses levaram 816,7 ms. Scheduler coalesceu 10 mil schedules em 1 commit, mas isso acontece depois da conversão.

**Impacto:** O batching reduz commits React, porém não evita CPU/GC de preparar snapshots descartados. Custo multiplica por tools, eventos e conversas paralelas.

**Correção recomendada:** Mover derivação cara para o flush agendado e cachear status/erro por revisão do output. Manter identidade de partes finalizadas e eventos semânticos íntegros. Não confundir número de commits com custo total de stream.

**Validação de aceite:** Em burst de 10 mil eventos, parsing de tools finalizados cresce com revisões/flushes, não com tokens. Medir CPU/frame time e manter eventos finais, erros e cancelamento consistentes.

**Fontes:** [src/client/lilka/hooks/useConversationStream.ts:1016](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/hooks/useConversationStream.ts:1016); [src/client/lilka/hooks/useConversationStream.ts:1385](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/hooks/useConversationStream.ts:1385); [src/client/lilka/utils/infer-tool-output-status.ts:38](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/utils/infer-tool-output-status.ts:38).

<a id="perf-19"></a>

### PERF-19 Marcador think faz reprocessar todo o texto acumulado

**P1 · Frontend streaming · Reproduzido isolado**

**Evidência:** reduceStreamTextDelta procura <think no rawText a cada delta e, uma vez encontrado, stripInlineReasoningTags reprocessa o texto inteiro, mesmo após fechamento. 20 mil deltas×16 caracteres: 454,5 ms sem tag e 3.057,3 ms com prefixo <think>internal</think>. Com tag, 10 mil→20 mil passou 760,6→3.057,3 ms.

**Impacto:** Crescimento superlinear no ensaio; bloqueio local tende a aumentar conforme resposta longa. Esses tempos são Bun isolado, não latência/frame time do Electron.

**Correção recomendada:** Parser incremental com estado inside/outside, lookbehind limitado para tags cortadas entre chunks e armazenamento de blocos. Evitar busca no prefixo já processado. Preservar structured reasoning e texto literal válido.

**Validação de aceite:** Testar tags divididas em qualquer posição, abertas/fechadas, múltiplos blocos e streams sem tags. Escala 5k/10k/20k/40k próxima de linear sem divergência textual.

**Fontes:** [src/client/lilka/utils/stream-event-state.ts:226](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/utils/stream-event-state.ts:226); [src/client/lilka/utils/reasoningText.ts:1](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/utils/reasoningText.ts:1).

<a id="perf-20"></a>

### PERF-20 Markdown e chaves de tools ainda repetem trabalho acumulado

**P2 · Frontend streaming · Código confirmado**

**Evidência:** AgentMsg usa memo e separa prefixo até última newline: proteção real. Nova newline invalida parsing do prefixo inteiro; parágrafo longo reprocessa bloco ativo. JSON.stringify de inputs para uma chave roda antes do useMemo.

**Impacto:** Respostas longas, tabelas/código e tools grandes podem gerar long tasks. Não é correto afirmar que todo histórico é reparseado incondicionalmente por token.

**Correção recomendada:** Renderizar blocos finalizados com identidade estável, limitar região ativa e frequência de formatação. Cache por revisão do input. Preservar semântica Markdown entre chunks.

**Validação de aceite:** Profiler com parágrafos longos, listas, fences/tabelas cortadas e tools grandes: medir p95 de flush e long tasks; sem mudança no Markdown final/seleção.

**Fontes:** [src/client/lilka/components/molecules/AgentMsg/AgentMsg.tsx:208](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/components/molecules/AgentMsg/AgentMsg.tsx:208); [src/client/lilka/components/molecules/AgentMsg/AgentMsg.tsx:934](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/components/molecules/AgentMsg/AgentMsg.tsx:934).

<a id="perf-21"></a>

### PERF-21 Histórico inteiro é renderizado sem janela de viewport

**P2 · Frontend memória · Código confirmado**

**Evidência:** MessagesList mapeia todas as mensagens. Novo array de mensagens pode recalcular resoluções de todas; checkpoint placement usa buscas repetidas. Existem React.memo e useMemo; não invalidam a ausência de paginação/virtualização neste caminho.

**Impacto:** DOM, layout e dados residentes crescem com o histórico. Banco real tem só 36 mensagens: não demonstra lentidão por grande histórico do usuário atual.

**Correção recomendada:** Paginação por cursor e janela de viewport, cache por mensagem/revisão e índice para checkpoints. Carregar detalhes/outputs sob demanda, preservando busca, acessibilidade e posição de scroll.

**Validação de aceite:** Fixtures de 100/1.000/10.000 mensagens com outputs: DOM limitado à janela; abrir/rolar/restaurar não cresce proporcionalmente ao histórico completo.

**Fontes:** [src/client/lilka/features/chat/components/MessagesList/MessagesList.tsx:164](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/chat/components/MessagesList/MessagesList.tsx:164); [src/client/lilka/features/chat/components/MessagesList/MessagesList.tsx:255](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/chat/components/MessagesList/MessagesList.tsx:255); [src/client/lilka/features/chat/components/MessagesList/MessagesList.tsx:291](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/chat/components/MessagesList/MessagesList.tsx:291).

<a id="perf-22"></a>

### PERF-22 Transcript e detalhes de filhos ficam residentes durante a execução

**P2 · Frontend memória · Risco por código**

**Evidência:** useConversationStream acumula cada evento em transcriptParts, rawText/text, parts/tools e mapas de filhos. completedResponse mantém transcript até atualização durável. Há cleanup de subscriptions, scheduler e handover; não há prova de leak.

**Impacto:** Longos runs e tools grandes mantêm representações simultâneas e podem criar pico no handover para histórico persistido.

**Correção recomendada:** UI deve manter janela/sumário limitado por bytes e referências ao journal durável. Fetch sob demanda dos detalhes de filhos e outputs. Não truncar contexto do modelo nem histórico durável para resolver custo de UI.

**Validação de aceite:** Executar stream longo/time grande e medir retained heap pós-handover. Limites da UI não perdem timeline durável, erro, tool result ou resubscription.

**Fontes:** [src/client/lilka/hooks/useConversationStream.ts:1046](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/hooks/useConversationStream.ts:1046); [src/client/lilka/hooks/useConversationStream.ts:292](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/hooks/useConversationStream.ts:292); [src/client/lilka/utils/stream-event-state.ts:406](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/utils/stream-event-state.ts:406).

<a id="perf-23"></a>

### PERF-23 Observadores de tasks atualizam estado por evento

**P2 · Frontend tasks · Código confirmado**

**Evidência:** useLiveTaskProgress faz setState por evento de execução/mensagem. Manager deduplica subscriptions de rede e limpa ao sair, mas cada listener reduz estado. React batching de um turno não assegura um commit por frame entre eventos separados.

**Impacto:** Muitos eventos/tasks simultâneos podem manter UI ocupada mesmo com transporte compartilhado.

**Correção recomendada:** Fila de redução semântica por task e flush visual coalescido; terminal força último flush. Limitar detalhes renderizados e preservar sequência/deduplicação.

**Validação de aceite:** Burst com múltiplos observadores: subscription única por task, commits limitados por cadence, último evento exibido e limpeza completa após unmount.

**Fontes:** [src/client/lilka/features/task-workflow/hooks/useLiveTaskProgress.ts:240](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/task-workflow/hooks/useLiveTaskProgress.ts:240); [src/client/lilka/features/task-workflow/hooks/useLiveTaskProgress.ts:280](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/task-workflow/hooks/useLiveTaskProgress.ts:280).

<a id="perf-24"></a>

### PERF-24 Abrir conversa pode aquecer primary e standby sem prompt

**P1 · ACP processos · Código e logs**

**Evidência:** Hook chama ensure ao montar. Servidor prepara primary e até um standby bem-sucedido; candidatos falhos podem ser tentados sequencialmente. Heartbeat 30 s idle/1 s busy mantém sessões; TTL 90 s só expira sem heartbeat. Não há cap global de sessões nesses caminhos. Logs reais anteriores registraram spawns/falha/retry sem mensagem enviada.

**Impacto:** Processos e estado de providers consomem recursos antes da intenção de executar. Multiplica por conversas/escopos. CPU/RAM reais por provider não foram medidos.

**Correção recomendada:** Inicializar no primeiro envio, ou warm-up explícito condicionado a orçamento e intenção. Desativar standby especulativo por padrão, limitar pool global/per provider e expirar idle mesmo com UI aberta. Reusar sessão válida preservando identidade/credencial.

**Validação de aceite:** Abrir chat sem enviar não cria processos no modo econômico. First-token latency e taxa de reutilização medidas; pool nunca supera cap; alternar escopo/fechar chat libera sessão sem interromper execução ativa.

**Fontes:** [src/client/lilka/hooks/useAcpWarmSession.ts:136](/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/hooks/useAcpWarmSession.ts:136); [src/server/lilka/messages/domain/services/acp-warm-session.service.ts:96](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/acp-warm-session.service.ts:96); [src/server/lilka/messages/domain/services/acp-warm-session.service.ts:289](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/acp-warm-session.service.ts:289).

<a id="perf-25"></a>

### PERF-25 stderr cresce sem teto por conexão

**P1 · ACP memória · Código confirmado**

**Evidência:** acp-stream concatena stderr vitalício numa string, inclusive warm connections; discovery também concatena. Após prompts, pode relogar toda a string acumulada. Código equivalente existe no bundle instalado. Volume real excessivo do usuário não foi medido.

**Impacto:** Provider verboso ou falho pode crescer RAM/logs indefinidamente. O risco se multiplica por processos aquecidos.

**Correção recomendada:** Ring buffer de bytes/linhas, contadores de descartes e logs incrementais/rate limit. Quando necessário, spool rotacionado com política explícita e redação. Preservar trecho recente útil ao diagnóstico.

**Validação de aceite:** Fixture emite stderr contínuo por tempo limitado: heap e logs atingem platô; Unicode não corrompe; últimas linhas e contagem original disponíveis; nenhum segredo em saída de teste.

**Fontes:** [src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:1123](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:1123); [src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:1223](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:1223); [src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:803](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:803); [src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:2501](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:2501).

<a id="perf-26"></a>

### PERF-26 kill marca sinal enviado como se processo tivesse terminado

**P1 · ACP processos · Reproduzido isolado**

**Evidência:** Cleanup comum envia SIGTERM ao filho direto, sem await de exit, grace/SIGKILL ou garantia dos descendentes. Fixture real exclusiva ignorando SIGTERM: child.killed=true, exited=false e alive=true; segunda chamada do manager não resolveu. Cleanup de teste usou SIGKILL no PID exclusivo e confirmou exit. Não foi confirmado provider real vazado.

**Impacto:** Wrapper, filho resistente ou descendentes podem continuar consumindo recursos após a sessão ser removida do mapa de ownership.

**Correção recomendada:** Separar signal-sent de exited. Aguardar exit com grace period, escalar somente o processo/grupo pertencente à sessão e confirmar encerramento. Não matar processos por nome. Preservar ownership para retry e aguardar teardown durante shutdown.

**Validação de aceite:** Fixtures cooperativa, SIGTERM ignorado, wrapper com neto e falha de spawn: nenhum PID exclusivo remanescente; processos de outras sessões intactos; shutdown conclui dentro do timeout.

**Fontes:** [src/server/lilka/messages/outbound/adapters/acp-process-manager.adapter.ts:59](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/acp-process-manager.adapter.ts:59); [src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:1378](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:1378); [src/server/lilka/messages/domain/services/acp-warm-session.service.ts:339](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/acp-warm-session.service.ts:339).

<a id="perf-27"></a>

### PERF-27 Retry, fallback e standby podem amplificar lançamentos

**P2 · ACP inicialização · Código e logs**

**Evidência:** Conexão tenta até três vezes em falhas transitórias com atrasos de 500/1.500 ms. Fallback/standby acrescentam tentativas. Logs de 21/10 mostram warm spawn, kill ~20 s depois, warning de retry e posterior outro provider. Não foi demonstrado loop infinito.

**Impacto:** Picos repetidos e startup de chat mais lento quando configuração/provider falha. Retry útil não deve ser removido indiscriminadamente.

**Correção recomendada:** Orçamento total por operação, classificar erro recuperável, circuit breaker/backoff por provider e nenhum standby especulativo em falha. Expor causa/tentativas. Cancelar espera e tentativa quando intenção do usuário terminar.

**Validação de aceite:** Fixture indisponível respeita número/tempo máximo e não deixa processos; provider recuperável retoma; nova credencial/configuração invalida bloqueio corretamente.

**Fontes:** [src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:1064](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:1064); [src/server/lilka/messages/domain/services/acp-warm-session.service.ts:96](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/acp-warm-session.service.ts:96).

<a id="perf-28"></a>

### PERF-28 Geração carrega histórico completo antes de limitar contexto

**P2 · Agentes e dados · Código confirmado**

**Evidência:** GenerateConversationStream busca em paralelo histórico durável completo e histórico de contexto ativo, ambos sem take/paginação. countUserMessages também carrega histórico completo para contar usuários. Uma janela posterior limita entrada do modelo, não elimina materialização local. Hoje há 36 mensagens no banco.

**Impacto:** Custo por turno aumenta com histórico e se multiplica com filhos/conversas. Contexto descartado pode já ter sido carregado, hidratado e mantido em RAM.

**Correção recomendada:** COUNT no SQL para contagem, leitura por cursor/janela e projeções distintas para contexto versus histórico durável. Manter recuperação/compaction/proveniência com acesso lazy ao necessário, sem perder âncoras de retomada.

**Validação de aceite:** Fixtures longas e com compaction: bytes/rows lidos por turno limitados ao necessário. Validação de resume anchor, revisões excluídas, checkpoints e contexto final equivalente.

**Fontes:** [src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts:384](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts:384); [src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts:1043](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts:1043); [src/server/lilka/messages/outbound/adapters/messages.repository.adapter.ts:51](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/messages.repository.adapter.ts:51).

<a id="perf-29"></a>

### PERF-29 Contexto de diálogo e plano inteiro crescem com o time

**P2 · Agentes e times · Código confirmado**

**Evidência:** answeredPairs acumula perguntas/respostas de todos workers e reconstrói histórico para cada resposta. Há até oito round-trips por worker, sem orçamento agregado por time nesse caminho. Coordenador carrega/parseia/serializa plano JSON inteiro em cada update de worker, incluindo resultados acumulados.

**Impacto:** Memória e serialização locais crescem com tamanho do time/diálogo. Texto cumulativo pode crescer quadraticamente; janela posterior do modelo não elimina construção local.

**Correção recomendada:** Orçamento agregado de diálogo e contexto incremental/resumido com referências duráveis; separar status/resultados de workers do JSON de plano. Evitar reserializar resultados finalizados em cada atualização. Preservar causalidade/proveniência.

**Validação de aceite:** Variar workers e perguntas: medir bytes reconstruídos/serializados por atualização e tokens efetivos. Não perder resposta ask_parent, bloqueio, receipt nem resultado final.

**Fontes:** [src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:710](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:710); [src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:973](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:973); [src/server/lilka/messages/domain/services/acp-team-coordinator.service.ts:52](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/acp-team-coordinator.service.ts:52).

<a id="perf-30"></a>

### PERF-30 Macrobenchmark existente não inicializa com dependências atuais

**P1 · Medição e observabilidade · Falha reproduzida**

**Evidência:** Execução original falhou: Nest não resolve DatabaseReadinessService em DesktopHealthController; LocalBootstrapState também precisa de provider. Fixture temporária adicionando esses providers permitiu medir. Harness cobre providers/models/user-settings, não todos os agentes. Comparação histórica informou runtime diferente e ficou inconclusiva.

**Impacto:** A aprovação antiga do harness não garante que ele mede a versão atual, e números de health não representam performance de agentes/SQLite completo.

**Correção recomendada:** Atualizar wiring do harness em tarefa de implementação, incluir cenários agents/teams/ACP stub/journal/consumer lento e budgets de processo/bytes. Separar métricas import/bootstrap/post-listen/ready e TTFT/provider/tools/persistência/paint. Não mascarar DI com mocks de toda a aplicação.

**Validação de aceite:** Harness original deve rodar sem preload. Casos falhos retornam não zero; baseline comparável por runtime/hardware e versões. Métricas de startup cobrem a abertura completa, não apenas bootstrapMs do Nest.

**Fontes:** [test/performance/macro/macro-app.ts:61](/Users/caleul/Documents/Work/Projects/lilka/test/performance/macro/macro-app.ts:61); [test/performance/macro/macro-harness.ts:67](/Users/caleul/Documents/Work/Projects/lilka/test/performance/macro/macro-harness.ts:67); [src/server/lilka/desktop-health.controller.ts:19](/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/desktop-health.controller.ts:19).

## Ordem recomendada de implementação

1. **Reduzir custo imediato e medir corretamente:** PERF-01/02 (fundos estáticos/baixo consumo e sem previews), PERF-03/04/05 (skills), PERF-30 (harness/telemetria). Medir com mesma instalação/dataset antes e depois, sem rodar load test ao mesmo tempo.
2. **Conter amplificação de execução:** PERF-13/14/15 (admissão, fila e validação compartilhada), PERF-16/17 (replay e journal), PERF-24/25/26 (warm pool, stderr e saída real de processos).
3. **Reduzir custo por evento:** PERF-18/19/20/22/23. A correção deve manter eventos semânticos e histórico durável, em vez de escondê-los da UI ou descartá-los.
4. **Trabalho incremental e sob demanda:** PERF-06/07/08/09/10/11/12/27/28/29. Priorizar conforme dataset e uso efetivo, sem atribuir todos ao pico inicial.

Não é necessário trocar banco ou reescrever o frontend para corrigir os mecanismos demonstrados. SQLite serializa escritas por conexão de propósito (`sqlite-write-coordinator.helper.ts`); a fila compartilhada protege correção transacional, mas precisa de métricas de espera/backlog e admissão upstream. Remover essa serialização para obter paralelismo pode introduzir falhas de transação. `PRAGMA quick_check` no boot também tem custo proporcional ao banco; nenhuma medição desta auditoria o isolou como gargalo e não se recomenda removê-lo sem preservar integridade/recuperação.

## Proteções existentes que devem ser preservadas

- Uma geração ativa por conversa; isso não limita conversas/times diferentes.
- Limites de profundidade, steps e perguntas por worker; são insuficientes para largura/bytes, mas úteis.
- Budget de advisors e limites de execução fechada. A fábrica corrente de sessão fechada retorna null no caminho inspecionado; não atribuir o consumo padrão à lógica fechada apenas porque ela existe.
- Cancelamento cooperativo, cleanup de subscriptions e scheduler e liberação após drain. Os ensaios cooperativos encerraram sem workers/perguntas pendentes.
- Journal com lotes limitados e tratamento de erro; a lacuna é o orçamento agregado da fila.
- Warm session reutiliza conexão válida e compartilha inicialização concorrente; a correção de pool não deve criar spawns duplicados.
- Preview caro do catálogo já é estático. A remoção segue decisão de produto; não corrige suposto WebGL por cartão que não foi observado.
- Nenhum teste demonstrou leak efetivo de RAM ou provider real. Retenção de eventos, backlog e falha de encerramento sob fixture são conclusões distintas.

## Verificação executada

**185 testes passaram, 1 foi ignorado, zero falhas nos testes focados.** Foram 46 de geração/contexto, 54 de subagentes/dispatcher/advisors/diálogo e 85 de warm/processos/stream ACP. O skip é um ramo de terminal nativo indisponível na sandbox. Não é uma execução da suíte completa, do typecheck global ou de CI.

Os probes adicionais usam implementações reais com entrada sintética: reducer/parser/scheduler, líder/coordenador, replay, JournalPartBuffer e AcpProcessManager com processo local exclusivo. O processo que ignorava SIGTERM foi encerrado e teve a saída confirmada. A falha do macrobenchmark original foi mantida como evidência, sem mascarar sua saída não zero.

Com a fixture de DI temporária, em banco em memória e apenas providers/models/user-settings:

| Medição isolada | Resultado |
| --- | --- |
| Bootstrap da fatia Nest, 3 amostras | p50 241,6 ms; p95 391,1 ms; RSS delta mediano 66,7 MiB |
| HTTP /health, 100 operações | p50 0,1195 ms; p95 0,2408 ms |
| CreateProvider, 100 operações | p50 0,3506 ms; p95 0,5547 ms |
| QueryProviders, 100 operações | p50 0,6171 ms; p95 0,7931 ms |
| Load /health, concorrência 1 / 4 / 16 por 1,5 s | ~13.188 / 27.830 / 38.841 req/s; zero erros |
| p99 do mesmo load | 0,3668 / 0,5625 / 1,0031 ms |

Esses números indicam que a fatia HTTP simples responde rapidamente; não medem startup do app completo, SQLite com acervo real, agentes ou provider. Três amostras não dão p95 robusto; o load é curto. Não foi demonstrada saturação com essa varredura: a saída automática “saturation ≈ concurrency 16” não basta, pois throughput ainda cresceu e não houve teste além de 16. Baseline histórico ficou inconclusivo por runtime diferente.

## Matriz de aceitação após as correções

| Cenário | Fixture e instrumentação | Critério |
| --- | --- | --- |
| Startup frio e quente | Mesmo acervo, 3 repetições mínimas; ps/footprint/trace/health | Comparar abertura completa e pico; registrar I/O, queries e tempo por fase |
| Idle visível/oculto | Fundo estático, monitor/tamanho fixos, 60 s por condição | Sem render decorativo contínuo; CPU gráfica em platô baixo; nenhum polling vazio |
| Agente único | Executor stub com cadência/controlador de pausa; depois provider real aprovado | TTFT, p95 de entrega visual, atraso de journal, heap e árvore de processos |
| Subagentes e times | 1/4/16/40 spawns, dois times, nested depth máximo | Concorrência/bytes limitados, justiça, sem starvation/deadlock, cancelamento de fila |
| Consumidor/SQLite lentos | Pausar consumidor e writer por intervalos controlados | Backlog limitado, sem perda/duplicação; erros e terminal duráveis |
| Streams longos | 5k/10k/20k/40k deltas; think e tools grandes | Escala próxima de linear e UI responsiva; manter igualdade de resultado |
| Cancelamento e fechamento | Stub cooperativo, resistente a SIGTERM, wrapper com descendente | Saída real confirmada dos PIDs pertencentes à sessão, sem atingir terceiros |
| Retenção e reabertura | 10/30/60 min com ciclos de conclusão/reconexão | Heap pós-GC/footprint estabilizam; listener/handle/process count não crescem continuamente |
| Histórico e browser | 100/1k/10k mensagens e múltiplas páginas locais | DOM/dados residentes limitados; restauração e trabalho do usuário preservados |

As durações e metas são critérios propostos para validar implementação, não testes já executados. Modelo real, tokens faturados, IO das ferramentas reais e processos de cada ACP ainda exigem sessão controlada por provider. Não se deve promover os stubs locais a prova de performance ponta a ponta com modelos reais.

## Evidências e reprodução

Os arquivos de evidência ficam em [evidence/lilka-performance-audit-20261021](evidence/lilka-performance-audit-20261021). `issues.json` é a fonte estruturada do inventário; `measurements.json` distingue medições transcritas do turno inicial, testes e leituras atuais. As séries completas de ps do primeiro turno não foram salvas: os valores foram transcritos das saídas das ferramentas, e os samples disponíveis foram preservados em trechos.

- `frontend-streams.md`, `agents-backend.md`, `acp-processes.md`: relatórios independentes com revisão crítica.
- `frontend-microbench-results.jsonl`, `agents-probe-results.jsonl`, `run-retention.json`, `journal-probe-results.json`, `acp-ignore-term-results.jsonl`: resultados dos mecanismos isolados.
- `macro-server.log`: falha original de DI; `macro-server-fixture.log` e `load-fixture.log`: medições com fixture e ambiente isolados.
- `generation-context-tests.log`: testes locais de geração/contexto. Os demais totais e comandos são registrados nos relatórios independentes.
- `startup-sample-excerpt.txt` e `gpu-sample-excerpt.txt`: amostras nativas, sem os inventários completos de imagens carregadas.

Reprodução no workspace atual, sem modelos externos:

```bash
bun docs/sdd/evidence/lilka-performance-audit-20261021/frontend-microbench.ts
bun docs/sdd/evidence/lilka-performance-audit-20261021/agents-probe.ts
bun docs/sdd/evidence/lilka-performance-audit-20261021/run-retention.ts
bun docs/sdd/evidence/lilka-performance-audit-20261021/journal-probe.ts
```

Os probes são fixtures de diagnóstico, não testes de regressão permanentes do produto. Usam caminhos locais para a implementação; execute no mesmo checkout ou ajuste esses caminhos. Antes de reproduzir macro/load, use `LILKA_DATA_DIR` exclusivo, o wrapper `test:bounded` e a fixture `macro-di-fixture.ts`. O probe SIGTERM cria e encerra um processo exclusivo e deve ser reproduzido com supervisão do cleanup. Não iniciar ACPs reais para reproduzir os achados locais.


## Revisão durante a implementação de budgets

A revisão independente confirmou que PERF-16 permanecia aberto mesmo após limitar canal e writer: `ConversationGenerationRunService.events` ainda retinha todos os chunks e cada subscriber de `node:events.on` tinha uma fila implícita sem limite. A correção em andamento adiciona janela256KiB/512eventos porrun e4MiBglobais, cobrados também no agregado32MiB; o transporte mantém índices absolutos e sinaliza ressincronização quando a janela foi ultrapassada. O cliente reconstrói a apresentação por páginas do journal confirmado e continua acompanhando commits tardios. Cancelar/reiniciar não redispara geração. Os contratos e o pacote final ainda precisam ser validados conjuntamente.

PERF-17 também exigiu quota durável: limitar RAM e cada lote64KiB não limita o acúmulo noSQLite. A política em implementação limita bytes lógicos/rows de diagnóstico, reserva controle terminal e falha explicitamente ao atingir quota; não apaga automaticamente conteúdo canônico. Esse teto não representa tamanho físico do banco, WAL, índices ou snapshots do filesystem.

A nova revisão de closedexecution encontrou `closedTrace`/observações/erros fora do orçamento e limites configuráveis sem teto absoluto. A correção em andamento limita steps/effects/decisões e bytes retidos, cobrando cópias persistentes emRAM atéprune. Diagnósticos grandes precisam indicar omissão explicitamente; não podem aparentar histórico integral. O relatório de implementação registra testes e gates finais separadamente.


## Achados adicionais na validação V11/V12

O inventário estruturado foi ampliado até PERF-33. PERF-31 registra a divergência real entre229.499caracteres canônicos e114.755confirmados no journal ao atingir quota. A correção V12 passou no pacote: prefixo integral exato, erro terminal e nenhum reenvio automático. PERF-32 registra o risco independente de duplicar assistant se o journal falhar após canonicalsave; a regressão com UseCase/SQLite real mantém uma identidade. PERF-33 registra despacho incorreto de `ask_parent`/`submit_result` pela descoberta; o diálogo V12 passou com cap1 e sete requisições estritas.

Esses achados pertencem às tasks A04/A03/A06 existentes. A aprovação funcional desses casos não fecha R01, os demais cenários nem a medição estatística de produção. As falhas originais permanecem preservadas ao lado dos retestes.

## Achados adicionais na validação V13/V14

O inventário estruturado agora chega a PERF-40. A recuperação de journal rejeitava129chamadas pequenas e ignorava narrativa legada `textDelta` (PERF-34/35); testes SQLite reais reproduziram as duas falhas antes da correção, e o candidato V13 passou seis pontos de SIGKILL sem nova inferência. Perguntas duráveis ficavam pending após restart, enquanto a leitura apenas sintetizava cancelamento (PERF-36). O boot agora persiste o encerramento antes de aceitar novas perguntas.

Os limites de diálogo eram locais ao run e permitiam crescimento agregado sem teto (PERF-37). O novo accounting limita RAM8MiB dentro do agregado32MiB,1024scopes/perguntas e SQLite lógico64MiB/100k linhas. Reservas antecedem cópias de contexto/resposta e hidratação; créditos permanecem até SQL e consumidores reais encerrarem. Triggers contabilizam writers diretos/UPSERT/REPLACE e reservam o controle de cancelamento. Erros locais de quota podiam ser transformados pelo SDK em tool-error e causar outra inferência/fallback (PERF-39); guards e fixtures estritas agora impedem essa continuação.

A interrupção intencional do soak revelou ausência de handlers cooperativos no CLI (PERF-38). Seis processos próprios foram encerrados por resgate com identidade nativa; zero restantes. A correção foi validada com SIGINT real do app empacotado: status cancelled, saída130,14processos próprios encerrados e sentinel externo preservado. Isso valida cleanup, sem equivaler ao soak60 concluído.

O cancelamento da hierarquia V14 passou, mas SIGKILL/restart deixou os comprovantes de entrega do líder e worker em processing apesar de pergunta/root terminais (PERF-40). Evidência original: `implementation/candidate-v14-dialogue-interruptions-receipt-failed`. A correção e reteste estão em andamento. O relatório de implementação mantém estados por versão e não promove esses resultados a aceite integral do plano.

## V19 — FULL físico reproduzido; recuperação terminal pendente

PERF-47 foi corrigido no desktop V19, com 11 testes focados: o bootstrap preserva o `LILKA_DATABASE_PATH` explícito em vez de descartá-lo. A campanha passou a atingir o banco no volume privado e comprovou `SQLITE_FULL` real. Isso corrige a configuração; não aprova a recuperação da geração.

PERF-48 permanece aberto. A primeira tentativa V19 (`/private/tmp/lilka-quality-5puvoP/artifacts`) falhou em `PHYSICAL_FULL_CANONICAL_OR_PREFIX_NOT_RECOVERED`, com cleanup 14/0. A segunda (`/private/tmp/lilka-quality-gC82Z9/artifacts`) preserva diagnóstico específico: journal válido com 5 batches e 229.732 bytes, prefixo confirmado e final proibido ausente, mas zero assistants e run ainda `running` após liberar espaço. A correção de produto e novo aceite L2 estão pendentes. O harness não repara o banco nem relaxa o oráculo.

## PERF-49 — graceful shutdown V22 não aceito

A revisão independente do backend confirmou que o fechamento WebSocket V22 pode produzir `server not running` e impedir `Nest.callShutdownHook`, incluindo teardown ACP/MCP. O CI V22 de 158 arquivos e 800 testes permanece aprovado no seu escopo, mas não comprova esse contrato de encerramento. O término forçado de processos também não substitui hooks cooperativos.

PERF-49 está aberto. O backend implementará singleflight e regressão com Fastify/Nest reais e sentinel dos hooks para V23. As campanhas restantes foram adiadas até a correção. A fonte V22 não deve receber aceite de graceful shutdown nem herdar a validação do futuro candidato. Nenhum app, teste ou código foi alterado por esta atualização documental.

## PERF-50 — journal progressivo de filhos inline

O diagnóstico V24 `vfYFTv` confirmou zero batches no worker e no líder; o root tinha apenas seis registros de intenção de ferramenta do pai. O caminho progressivo de `execute_tool` não persistia os deltas em journal próprio do filho antes do terminal. Isso é ausência de registro durável progressivo; não constitui evidência de perda de um prefixo já confirmado, pois esse registro não existia.

O backend implementa trace/call próprio antes do provider, `JournalPartBuffer`, canônico confirmado, cancelamento e recuperação de receipts no boot. PERF-50 permanece aberto até novo L2 e CI da fonte corrigida. A aprovação anterior do CI não fecha esta variante.

## PERF-51 — cancelamento ACP cooperativo ainda aberto

A execução estrita V26 `LrGx0H` terminou com cleanup 24/0. Retry, autenticação e resposta humana passaram nos respectivos casos. O cancelamento humano, porém, observou `human-request → human-cancel-wire-matched → SIGTERM → exit0`, sem qualquer request `session/cancel` e sem `turn-complete cancelled`. A correção anterior do oráculo de corrida não encerrou o problema: ela revelou uma lacuna real do produto, não apenas falha do harness.

O adapter enviava `session/cancel` na compaction, mas o finally normal encerrava o processo diretamente. O backend foi autorizado a implementar cursor/pending reutilizado, callback real de escrita, grace limitado a 500 ms, ACK correlacionado ao mesmo prompt e retenção da admissão até saída real. A fonte, build e CI V27 estão pendentes. O CI V26 de 165 arquivos/844 testes é antecedente; não prova essa correção. PERF-51 e os 38 cenários globais continuam sem aceite integral.

## PERF-54 e PERF-55 — transcrições grandes e ownership do mapper

A pressão nativa V27 com 2.000 resultados de 4 KiB excedeu a retenção de 8 MiB. A implementação passou a preservar os batches canônicos originais em campos privados, separados do journal redigido, e a persistir uma referência versionada no assistant. Contexto valida a capacidade antes do provider; detalhes e export percorrem páginas. Os limites de memória não foram elevados para acomodar uma cópia completa do histórico.

O primeiro pacote V28 passou no typecheck e nos testes focados de journal, contexto, export paginado, migração, recovery e UI. A execução real `kxgIGP`, porém, falhou após 4.131 partes e 7.544.073 bytes canônicos confirmados, com `fallback_exhausted` e limpeza de 16 processos/zero restantes. O mapper removia argumentos concluídos sem liberar seus créditos, atingindo 4 MiB na chamada de índice 1.377. Isso é PERF-55, reproduzido por sequência determinística; não estabelece vazamento físico de RAM.

A fonte V29 corrige o ownership por entrada, substitui leases antes de liberar a anterior e mantém crédito do retorno terminal até o consumidor admitir os chunks. Tombstones e nomes continuam limitados. Os 93 testes focados de mapper, tracker e adapter passaram, com revisão independente. O novo aceite empacotado, a exportação do mesmo histórico, dois reinícios forçados, CI integral e medições finais continuam necessários. A evidência negativa V28 foi preservada em `implementation/candidate-v28-local-acp-native-pressure`.


## PERF-58 — primeira reabertura relê pacotes publicados pela API

O V33 `qGQLDa` registrou revisão no banco e ausência de `sourceRevision` no cache para os 10 pacotes inspecionados. No primeiro reboot sem alterações, a materialização fez 60 SELECTs de conteúdo e 240 leituras de arquivo, somando 252.360 bytes em disco, sem regravar conteúdo. O diagnóstico não estabelece uma causa direta das ventoinhas.

A correção V34 propaga a revisão capturada na mesma transação da mutação e vincula importações de snapshot à identidade e ao conteúdo exatos após commit. A sincronização de scripts verifica estabilidade da revisão; snapshots arbitrários antigos continuam sem poder declarar a revisão atual. Falha opcional de cache não reverte uma publicação já confirmada. Criação, alteração de arquivo, rename, migração, clone, pacote revisado, concorrência, rollback e invalidação por corrupção passaram em fixtures reais de SQLite/filesystem.

Os 62 testes focados, o typecheck global e o build passaram. Os testes empacotados pequeno, representativo e grande passaram: 30, 1.048 e 2.076 pacotes, respectivamente, com zero leitura SQL/arquivo de conteúdo e zero escrita na materialização do primeiro reboot. Cada cenário também passou pelas variantes de índice e arquivos interrompidos preparadas com o app parado. A validação de interrupções reais, das demais campanhas e das medições finais permanece separada. Ver [evidência PERF-58](evidence/lilka-performance-implementation-20261021/implementation/perf58/README.md).


## PERF-59 — bootstrap regrava timestamps de projetos sem mudanças

A mudança real de data root no pacote V34 iniciou o backend, mas alterou `updatedAt` dos dois projetos. A comparação campo a campo preservou todos os demais campos, skills e arquivos. `EnsureDefaultProjectUseCase` chamava `clearAllEmojis` em todo boot; o adapter executava UPDATE sem filtro, e o `@UpdateDateColumn` do TypeORM atualizava também linhas cujo emoji já era nulo.

O patch V35 acrescenta `WHERE emoji IS NOT NULL`. A limpeza legada continua incluindo strings vazias, mas ocorre uma vez. A regressão com entidade real e SQLite em arquivo falhou antes do patch e passou depois: zero linhas afetadas para projetos já limpos, timestamps de linhas não elegíveis preservados e reabertura idempotente. Três testes focados e a revisão independente passaram. O novo typecheck/build e as campanhas empacotadas estão em execução; nenhuma aprovação de versão anterior substitui esses gates. Ver [diff exato e evidência](evidence/lilka-performance-implementation-20261021/implementation/perf59/negative-v34-project-bootstrap-metadata/exact-field-diff.json).


## PERF-60 — staging não publicado permanece após interrupção

A interrupção real de materialização pública no V35 pausou o backend com 253 de 513 arquivos no estágio `next`. Após SIGKILL, o SQLite e o pacote anterior foram recuperados corretamente. O staging, porém, reteve 253 arquivos e 132.836 bytes lógicos após dois boots. Não havia `previous` necessário para rollback. Isso é retenção lógica de arquivos; não estabelece heap ou alocação física crescente.

A correção V36 cria um descriptor de ownership versionado e atômico antes do conteúdo e reconcilia staging uma vez por raiz, dentro da fila de filesystem. Só é elegível o estado reconhecido da mesma raiz/host, com PID definitivamente morto e `next` regular, sem backup ou entradas desconhecidas. Donos vivos, EPERM, symlinks, protocolos inválidos, roots estrangeiros e artefatos legados são preservados. A varredura limita inventário, bytes e tempo cooperativo; motivos de skip são contadores fixos sem conteúdo ou caminhos.

Os 37 testes focados e a revisão de fonte passaram. A retomada real dos novos stagings no pacote V36 permanece um gate separado. Artefatos antigos sem descriptor, inclusive o usado na evidência, não serão apagados automaticamente. Ver [evidência negativa](evidence/lilka-performance-implementation-20261021/implementation/perf60/negative-v35-next-only-orphan/result.json).


## Reconciliação de implementação V38

A implementação local foi concluída e verificada na build V38: typecheck global, 209 arquivos/1.197 testes sem falhas e 35 campanhas estritas do app empacotado. H01 agora possui alocação explícita e allowlist exata de portas no macOS. PERF-61–64 registram as corridas adicionais de confirmação, cancelamento, fila e navegação, com correções e regressões.

O feedback aparece desde o envio e representa as fases observadas. O custo de conclusão ACP anterior foi aceito pelo usuário; startup, TTFT, temperatura e aceite nativo/estatístico continuam qualificados. As medições V36 não foram renomeadas como V38. [Resultado atual e evidências](lilka-performance-implementation-results-20261021.md).
