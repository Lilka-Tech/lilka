from pathlib import Path
import json,html
root=Path('/Users/caleul/Documents/Work/Projects/lilka')
out=root/'docs/sdd/evidence/lilka-performance-audit-20261021'
issues=[]
def add(id,area,priority,status,title,evidence,impact,fix,accept,refs):
 issues.append(dict(id=f'PERF-{id:02}',area=area,priority=priority,status=status,title=title,evidence=evidence,impact=impact,fix=fix,accept=accept,refs=refs))
add(1,'Fundos','P1','Medido no app','Threads mantém trabalho gráfico contínuo em repouso',
'O banco real seleciona rb-threads. Na lista de projetos, o processo gráfico usou aproximadamente 80–137% CPU; ocultar a janela levou gráfico/renderer a 0%, e restaurar levou o gráfico a 123,9%. Sample contém chamadas Metal/AGX. O shader percorre 40 linhas com duas funções Perlin por linha/pixel a cada frame, sem cap de FPS visível.',
'CPU, trabalho gráfico, energia e aquecimento contínuos sem atividade útil. Speed/opacity não limitam o número de frames nem o cálculo do shader. O teste de visibilidade sustenta a atribuição, mas não isola exclusivamente o shader de toda composição da janela.',
'Usar fundo estático como padrão: sólido, gradiente estático, dots, grid ou lines. Substituir os presets WebGL caros por equivalentes estáticos. Animação só permanece se demonstrar orçamento baixo; pausar em idle, hidden e janela ocluída, limitar FPS e resolução, sem shader procedural pesado.',
'Comparar a mesma janela/tamanho/monitor com fundo estático versus atual por 60 s, em 3 repetições. Meta proposta: mediana de CPU do processo gráfico ≤2% e nenhum ciclo decorativo contínuo no modo estático. Medir também footprint e frame time; metas ainda não validadas.',
['src/client/lilka/components/react-bits/Threads/Threads.tsx:36','src/client/lilka/components/react-bits/Threads/Threads.tsx:108','src/client/lilka/components/react-bits/Threads/Threads.tsx:223','src/client/lilka/features/appearance/backgrounds/ReactBitsBackground.tsx:149'])
add(2,'Fundos','P1','Decisão de produto','Remover pré-visualizações de fundos',
'O catálogo já usa miniaturas estáticas nos presets caros; não há evidência de um WebGL vivo por cartão. O preview de leitura ainda monta gradient-flow animado e amostras de chat/tools.',
'Preview animado acrescenta trabalho ao configurar aparência. A remoção das miniaturas estáticas é a simplificação solicitada, não uma causa de CPU comprovada.',
'Remover BackgroundPreview/iconNode dos cartões de fundos e a superfície de preview de leitura que renderiza fundo. Manter nome, descrição e controles de seleção/aplicação. Não ampliar automaticamente para previews estáticos de temas, ícones ou explorador.',
'Na configuração de fundos, nenhuma instância de BackgroundCanvas, canvas WebGL ou loop de animação de preview. Seleção, aplicar, cancelar e acessibilidade continuam funcionando.',
['src/client/lilka/features/console/views/AppearanceView/BackgroundManager.tsx:133','src/client/lilka/features/console/views/AppearanceView/BackgroundManager.tsx:175','src/client/lilka/features/console/views/AppearanceView/ConversationReadabilityManager.tsx:35'])
add(3,'Startup e dados','P1','Reproduzido e código','N+1 de arquivos de skills sem índice na FK',
'1.028 skills e 8.056 arquivos/45.119.058 caracteres. hydrateFilesForMany usa Promise.all de uma consulta por skill. PRAGMA mostra só índice PK; EXPLAIN confirmou SCAN skill_file_entity. SQL equivalente read-only: 33,412 s com 1.028 consultas, 0,195 s com consulta única. Sample do startup mostra mutex SQLite e páginas overflow. Caminho também existe no bundle instalado.',
'CPU/I/O e alocações transitórias no startup. No app: 21,58 s até pronto, backend perto de um núcleo e RSS de até 1,46 GiB; footprint físico máximo ~660 MiB. SQL isolado não é benchmark completo do app e não prevê ganho de 171x nele.',
'Adicionar migração idempotente de índice em skillId. Hidratar arquivos em lote, agrupando por skill e dividindo listas conforme limites SQLite, com concorrência limitada. Evitar join de conteúdo que multiplique linhas por outras relações.',
'EXPLAIN usa índice para busca por skillId. Query count limitado por lote, sem uma query por skill; comparar startup e memória com o mesmo banco de 1.028 skills. Validar skills sem arquivos, caminhos inválidos, grupos e ownership.',
['src/server/lilka/skills/outbound/adapters/skill.repository.adapter.ts:23','src/server/lilka/skills/outbound/adapters/skill.repository.adapter.ts:28','src/server/lilka/skills/outbound/adapters/skill.repository.adapter.ts:32'])
add(4,'Startup e dados','P1','Código confirmado','Filtro de projeto acontece depois de carregar skills globais',
'QuerySkillsUseCase chama findAll antes de filtrar projeto. O carregamento inclui arquivos/conteúdo; portanto chamadas nesse caminho podem pagar novamente o custo global. O catálogo paginado possui caminhos próprios: não atribuir este defeito a toda chamada de catálogo.',
'Projetos pequenos podem carregar conteúdo de todos os projetos, aumentando latência e heap desnecessariamente.',
'Aplicar scope, ownership, filtros e paginação no SQL. Separar DTO de metadados da leitura dos arquivos; carregar conteúdo somente por IDs efetivamente solicitados. Preservar as regras de compartilhamento.',
'Uma consulta de projeto não hidrata conteúdo de outros projetos. Testar recursos locais, compartilhados, órfãos e catálogo incremental; registrar bytes e número de queries.',
['src/server/lilka/skills/domain/use-cases/query-skills.use-case.ts:32','src/server/lilka/skills/outbound/adapters/skill.repository.adapter.ts:57'])
add(5,'Startup e dados','P1','Código e logs','Bootstrap sincroniza todas as skills em toda abertura',
'SkillsRegistry obtém todas as skills e sincroniza os pacotes com até oito workers. reuseIdentical evita regravar parte dos arquivos, mas exige leitura/comparação de cada pacote. Logs posicionam esse trabalho no final do startup.',
'A aplicação repete trabalho proporcional ao acervo mesmo sem alterações. Resolver o N+1 reduz uma parte, mas não elimina o custo do filesystem.',
'Usar manifesto/revisão de pacote para sincronização incremental; migrar com marcador durável e revalidar somente pacotes modificados ou ausentes. Tornar o fluxo cancelável sem deixar pacote parcialmente publicado. Manter SQLite como autoridade e preservar recuperação após mudança de diretório.',
'Segunda abertura sem mudanças não lê/compara o conteúdo de todos os 8.056 arquivos. Testar pacote removido/corrompido, novo arquivo, troca de storage root e interrupção durante materialização.',
['src/server/lilka/skills/outbound/adapters/skill.registry.ts:17','src/server/lilka/skills/outbound/adapters/skill-filesystem.adapter.ts:66'])
add(6,'Startup e dados','P2','Código confirmado','Reconciliação de memórias duplicada a cada 5 segundos',
'O worker chama migration e reconcile; para scope já ativado migration também chama reconcile. Cada passagem lê Markdown/registros e tenta atualizar checkpoint/outbox mesmo idênticos. Bundle instalado contém o mesmo caminho. Dataset atual: 55 memórias, ~113 KB; custo secundário neste cenário.',
'I/O, consultas e escrita evitáveis em idle; escala com quantidade de scopes e arquivos.',
'Executar reconcile uma única vez por scope/ciclo; usar revisão/dirty flag e backoff quando estável. Evitar transações para checkpoint idêntico. Preservar reconciliação periódica de segurança e detecção de mudanças externas.',
'Scope inalterado não gera duas varreduras nem transações de atualização sem mudança. Mudança externa, delete, outbox pendente e recuperação continuam convergindo.',
['src/server/lilka/memories/domain/services/native-memory-sync-worker.service.ts:68','src/server/lilka/memories/domain/services/native-memory-migration.service.ts:159','src/server/lilka/memories/domain/services/native-memory-projection.service.ts:121','src/server/lilka/memories/domain/services/native-memory-projection.service.ts:192'])
add(7,'Frontend idle','P2','Código confirmado','Polling do chat continua vazio, ocioso e oculto',
'ChatPage consulta gerações dos IDs a cada 1,5 s e cria um novo Set em cada resposta. Cerca de 40 consultas/min por montagem. Sem guard de document.hidden/lista vazia. No ramo sem projectScope uma nova lista também pode reiniciar o efeito; Work com projeto usa array memoizado.',
'Requisições, alocações e renders evitáveis; multiplicação por superfícies montadas.',
'Compartilhar estado de gerações via eventos; evitar consulta vazia, comparar conteúdo antes de setState e aplicar backoff/pausa quando oculto. Manter retomada e reconciliação ao voltar ao foco.',
'Zero polling para lista vazia; sem render quando o conjunto não mudou; parar/retomar corretamente ao ocultar, trocar projeto e reconectar.',
['src/client/lilka/features/chat/ChatPage.tsx:563','src/client/lilka/features/chat/ChatPage.tsx:595'])
add(8,'Frontend startup','P2','Código confirmado','Monaco é montado mesmo com editor oculto',
'WorkspaceFilesPanel inicia em conversations, mas monta CodeEditorArea escondido por CSS. useMonacoEditor cria editor com automaticLayout e o componente restaura arquivo/modelo sem flag de visibilidade.',
'Paga editor, módulos e restauração antes de usar a área de código. Refere-se à abertura do workspace, não explica isoladamente a tela Projects.',
'Lazy import e montagem no primeiro uso real do editor. Após uso, definir retenção explícita; suspender observers de layout invisíveis e descartar modelos sem consumidores conforme orçamento.',
'Abrir conversas não cria editor/modelo Monaco. Primeiro uso restaura arquivo corretamente; alternâncias preservam edição, undo e subscriptions sem duplicação.',
['src/client/lilka/features/projects/views/WorkspaceFilesPanel.tsx:323','src/client/lilka/features/code/hooks/useMonacoEditor.ts:191','src/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.tsx:285'])
add(9,'Frontend memória','P2','Código confirmado','Abas do Work Browser permanecem montadas',
'A primeira exibição do browser monta as abas restauradas. Abas inativas recebem display:none, sem política de suspensão/descarte. O browser não é iniciado automaticamente na tela Projects.',
'Memória e eventual atividade das páginas persistem após mudar de aba ou painel. O custo depende das páginas e não foi medido com navegação real nesta auditoria.',
'Montar a aba ativa primeiro; usar política explícita de limite e descarte de guests inativos. Preservar URL/estado restaurável e excepcionar páginas com sessão ativa, download ou trabalho que o usuário precise manter.',
'Ensaio com várias páginas locais: contar processos, footprint, atividade de aba oculta e restauração. Garantir que descarte não perde formulários/trabalho sem aviso.',
['src/client/lilka/features/projects/views/browser/WorkBrowserPanel.tsx:457','src/client/lilka/features/projects/views/browser/WorkBrowserTabWebview.tsx:18'])
add(10,'Frontend startup','P2','Código confirmado','Prefetch antecipa várias áreas e módulos pesados',
'Projects agenda imports de Workspace, Work, Harness e Console juntos em idle. Work tem imports de editor/Monaco. Prefetch de módulo não equivale a montar editor, mas faz download local/parse/evaluation e retenção de módulos.',
'Troca parte da latência de navegação por trabalho de startup, mesmo para áreas que não serão usadas.',
'Prefetch por intenção ou orçamento, escalonado e cancelável. Manter os módulos pesados em chunks realmente lazy. Medir abertura e primeira navegação para não transferir o problema.',
'Comparar CPU/long tasks/módulos carregados e p95 de primeira navegação, com e sem prefetch. Evitar regressão apenas deslocada para o primeiro clique.',
['src/client/lilka/layouts/AppShell/AppShell.tsx:219','src/client/lilka/lib/routePrefetch.ts:110'])
add(11,'Filesystem','P2','Risco por código','Watcher pode percorrer dependências e artefatos',
'O adapter persistente ignora dotdirs, mas não exclui node_modules/dist/build nem limita depth. Pattern é aplicado após receber evento. Banco atual tem zero watchers persistidos.',
'Possível alto custo de cadastro/eventos quando um watcher é habilitado sobre repositório grande. Não causou o startup medido.',
'Aplicar exclusões e escopo antes do watcher recursivo; agrupar roots, deduplicar eventos e limitar bursts. Tornar opt-in os diretórios que normalmente são ignorados quando o usuário precisar observá-los.',
'Fixture com dependency tree e burst: comparar tempo de readiness, handles, CPU e eventos. Arquivo relevante continua detectado; ignorados não geram trabalho downstream.',
['src/server/lilka/filesystem-watcher/outbound/adapters/chokidar-persistent-watch.adapter.ts:46'])
add(12,'Desktop','P2','Risco condicionado','Captura de histórico enumera thumbnails antes de selecionar a superfície',
'Quando consentimento/superfície/intervalo permitem captura, getSources pede thumbnails 1600×1000 de todas as superfícies da categoria, seleciona uma e também lê árvore de acessibilidade depth 8. Busy guard impede sobreposição.',
'Pode gerar custo periódico de CPU/gráficos/memória quando habilitado. Não há captura irrestrita nem atribuição medida a este componente.',
'Selecionar superfície com o mínimo de trabalho, reduzir resolução/frequência conforme mudança e reutilizar frame quando possível. Pausar quando não houver superfície relevante. Preservar consentimento e qualidade mínima da evidência.',
'Ensaio com uma e várias janelas consentidas: bytes/tempo por captura, contagem de thumbnails e zero capturas fora dos gates.',
['src/client/lilka/electron/history-observer.ts:303','src/client/lilka/electron/history-observer.ts:379'])
add(13,'Agentes e times','P1','Reproduzido isolado','Líder inicia workers sem admissão global ou por time',
'O método real runLeaderCoordination, com streams mock, iniciou 40 workers simultâneos após 40 spawn tool calls numa resposta. O Set acompanha execução, mas não é um semaphore. Depth 3 e steps 8 não limitam largura de um step.',
'Multiplica processos/modelos, contextos, tools, SQLite e streams. Times simultâneos agravam o consumo. Nenhum provider real foi acionado para quantificar sua CPU/custo.',
'Criar admissão compartilhada por desktop e limites por time/provider, fila cancelável, teto de filhos e orçamento de execução. Separar slots de trabalho executável dos pais suspensos aguardando filhos para evitar deadlock. Expor limite e estado de fila ao usuário.',
'Provas com 1/4/16/40 spawns, dois times e aninhamento: simultaneidade nunca ultrapassa limite; cancelamento remove fila; pais suspensos não bloqueiam filhos; justiça entre projetos e conclusão sem deadlock.',
['src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:701','src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:786'])
add(14,'Agentes e times','P1','Reproduzido isolado','Canal de eventos permite produtores ultrapassarem o consumidor',
'AsyncEventChannel usa push sem teto de bytes/eventos, e drivers continuam consumindo streams. Com consumidor pausado após 1 evento, 40 workers produziram 4.000 eventos; payload enfileirado ≥4.094.976 bytes. Após drenar, zero workers/perguntas pendentes.',
'Consumidor lento ou UI desconectada acumula RAM. Array.shift também adiciona trabalho quando o backlog cresce. O ensaio mostrou backlog, não leak residual.',
'Fila limitada por bytes com produtores aguardando capacidade; coalescer deltas preservando ordenação e eventos semânticos. Para geração independente da UI, persistir e expor cursor/replay paginado. Definir tratamento de consumidor desconectado.',
'Consumidor pausado não deixa heap/fila crescer além do orçamento. Sem perda de tool calls, terminal/cancelamento ou ordem. Retomada com cursor sem duplicação e produtores desbloqueados no cancelamento.',
['src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:58','src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:925'])
add(15,'ACP e times','P1','Reproduzido isolado','Cada worker revalida todo o time periodicamente',
'waitForWorker chama validate(plan) e depois espera 500 ms. validate percorre líder e todos workers, consultando configurações, ownership, grants e hidratações. Round simulado com método real: 1 worker=13 operações; 4=88; 16=928; 40=5.200. São chamadas mock de repositório/settings/hidratação, não contagem SQL real.',
'Custo O(W²) por rodada e competição no banco. 500 ms é espera depois da validação, portanto não equivale a exatamente duas rodadas por segundo.',
'Compartilhar validação estrutural por time/versão e observar receipts por eventos; invalidar imediatamente quando owner/grants/definição mudarem. Validar novamente no ponto de execução. Não usar cache que enfraqueça autorização.',
'Contagem por rodada cresce aproximadamente linearmente com workers. Mudança de grant/owner invalida cache e impede próxima ação; latência de autorização e receipt permanece correta.',
['src/server/lilka/messages/domain/services/acp-team-coordinator.service.ts:62','src/server/lilka/messages/domain/services/acp-team-coordinator.service.ts:148'])
add(16,'Agentes e memória','P1','Reproduzido isolado','Replay guarda todos os eventos do run em RAM',
'publishChunk sempre acrescenta em run.events. TTL 5 min e teto 200 só abrangem runs terminados, com limpeza a cada minuto. Método real reteve todos os 50 mil eventos; heap ~5,17→25,03 MiB. Ensaio de 8 runs×10 mil eventos reteve 80 mil eventos, heap ~50,48 MiB. Strings sintéticas de 128 caracteres; não equivalem a tools reais. 250 runs completos ficaram 200 após prune.',
'Runs longos ou muitos runs ativos não têm teto de bytes. Replay e event iterator também podem manter referências. RSS após limpeza não prova leak; heap caiu e allocator/GC retêm memória.',
'Replay durável com cursor/índice, janela recente em memória limitada por bytes e coalescência de deltas. Limitar orçamento ativo global. Preservar reconexão e separação entre observador e geração.',
'Long stream e múltiplos runs atingem platô de RAM; replay completo vem paginado do journal. Reconectar sem lacuna/duplicação; desligar observador não cancela geração intencionalmente.',
['src/server/lilka/messages/domain/services/conversation-generation-run.service.ts:187','src/server/lilka/messages/domain/services/conversation-generation-run.service.ts:229','src/server/lilka/messages/domain/services/conversation-generation-run.service.ts:559','src/server/lilka/messages/domain/services/conversation-generation-run.service.ts:838'])
add(17,'Journal e SQLite','P1','Reproduzido isolado','Tamanho do lote não limita fila de persistência',
'JournalPartBuffer limita lote a 16 parts/64 KiB, mas encadeia flushes em Promise sem orçamento agregado. Com appendPartBatch bloqueado, 2.000 tool-result de 4 KiB foram aceitos; só um lote iniciou, zero completaram e heap cresceu ~8,94 MiB. Após liberar, os 2.000 lotes terminaram. Texto comum de 10 mil deltas produziu 625 lotes no ensaio.',
'Quando SQLite fica lento, o produtor continua acumulando payloads/closures. O ganho de fluidez visual transfere pressão para RAM e pode atrasar finalização durável.',
'Medir backlog em bytes/idade e limitar fila total. Usar spool durável/batching apropriado e backpressure acima do teto, mantendo canal visual coalescido. Não voltar a bloquear cada token indiscriminadamente nem descartar evidência.',
'Escritor bloqueado/lento mantém backlog limitado e observável; erro de persistência chega ao resultado final. Drain e cancelamento terminam; texto, tool boundaries e recuperação permanecem íntegros.',
['src/server/lilka/execution-traces/application/services/journal-part-buffer.ts:6','src/server/lilka/execution-traces/application/services/journal-part-buffer.ts:101'])
add(18,'Frontend streaming','P1','Código e microbenchmark','Snapshot e parsing caros acontecem antes do batching visual',
'Cada publish mapeia todos toolCalls e parts; toAgentToolCall reparsa output JSON para extrair erro mesmo sem mudança, podendo fazê-lo duas vezes por tool. Isolado: 100 tools com JSON de ~100 KB, 200 eventos×2 mapas=40 mil parses levaram 816,7 ms. Scheduler coalesceu 10 mil schedules em 1 commit, mas isso acontece depois da conversão.',
'O batching reduz commits React, porém não evita CPU/GC de preparar snapshots descartados. Custo multiplica por tools, eventos e conversas paralelas.',
'Mover derivação cara para o flush agendado e cachear status/erro por revisão do output. Manter identidade de partes finalizadas e eventos semânticos íntegros. Não confundir número de commits com custo total de stream.',
'Em burst de 10 mil eventos, parsing de tools finalizados cresce com revisões/flushes, não com tokens. Medir CPU/frame time e manter eventos finais, erros e cancelamento consistentes.',
['src/client/lilka/hooks/useConversationStream.ts:1016','src/client/lilka/hooks/useConversationStream.ts:1385','src/client/lilka/utils/infer-tool-output-status.ts:38'])
add(19,'Frontend streaming','P1','Reproduzido isolado','Marcador think faz reprocessar todo o texto acumulado',
'reduceStreamTextDelta procura <think no rawText a cada delta e, uma vez encontrado, stripInlineReasoningTags reprocessa o texto inteiro, mesmo após fechamento. 20 mil deltas×16 caracteres: 454,5 ms sem tag e 3.057,3 ms com prefixo <think>internal</think>. Com tag, 10 mil→20 mil passou 760,6→3.057,3 ms.',
'Crescimento superlinear no ensaio; bloqueio local tende a aumentar conforme resposta longa. Esses tempos são Bun isolado, não latência/frame time do Electron.',
'Parser incremental com estado inside/outside, lookbehind limitado para tags cortadas entre chunks e armazenamento de blocos. Evitar busca no prefixo já processado. Preservar structured reasoning e texto literal válido.',
'Testar tags divididas em qualquer posição, abertas/fechadas, múltiplos blocos e streams sem tags. Escala 5k/10k/20k/40k próxima de linear sem divergência textual.',
['src/client/lilka/utils/stream-event-state.ts:226','src/client/lilka/utils/reasoningText.ts:1'])
add(20,'Frontend streaming','P2','Código confirmado','Markdown e chaves de tools ainda repetem trabalho acumulado',
'AgentMsg usa memo e separa prefixo até última newline: proteção real. Nova newline invalida parsing do prefixo inteiro; parágrafo longo reprocessa bloco ativo. JSON.stringify de inputs para uma chave roda antes do useMemo.',
'Respostas longas, tabelas/código e tools grandes podem gerar long tasks. Não é correto afirmar que todo histórico é reparseado incondicionalmente por token.',
'Renderizar blocos finalizados com identidade estável, limitar região ativa e frequência de formatação. Cache por revisão do input. Preservar semântica Markdown entre chunks.',
'Profiler com parágrafos longos, listas, fences/tabelas cortadas e tools grandes: medir p95 de flush e long tasks; sem mudança no Markdown final/seleção.',
['src/client/lilka/components/molecules/AgentMsg/AgentMsg.tsx:208','src/client/lilka/components/molecules/AgentMsg/AgentMsg.tsx:934'])
add(21,'Frontend memória','P2','Código confirmado','Histórico inteiro é renderizado sem janela de viewport',
'MessagesList mapeia todas as mensagens. Novo array de mensagens pode recalcular resoluções de todas; checkpoint placement usa buscas repetidas. Existem React.memo e useMemo; não invalidam a ausência de paginação/virtualização neste caminho.',
'DOM, layout e dados residentes crescem com o histórico. Banco real tem só 36 mensagens: não demonstra lentidão por grande histórico do usuário atual.',
'Paginação por cursor e janela de viewport, cache por mensagem/revisão e índice para checkpoints. Carregar detalhes/outputs sob demanda, preservando busca, acessibilidade e posição de scroll.',
'Fixtures de 100/1.000/10.000 mensagens com outputs: DOM limitado à janela; abrir/rolar/restaurar não cresce proporcionalmente ao histórico completo.',
['src/client/lilka/features/chat/components/MessagesList/MessagesList.tsx:164','src/client/lilka/features/chat/components/MessagesList/MessagesList.tsx:255','src/client/lilka/features/chat/components/MessagesList/MessagesList.tsx:291'])
add(22,'Frontend memória','P2','Risco por código','Transcript e detalhes de filhos ficam residentes durante a execução',
'useConversationStream acumula cada evento em transcriptParts, rawText/text, parts/tools e mapas de filhos. completedResponse mantém transcript até atualização durável. Há cleanup de subscriptions, scheduler e handover; não há prova de leak.',
'Longos runs e tools grandes mantêm representações simultâneas e podem criar pico no handover para histórico persistido.',
'UI deve manter janela/sumário limitado por bytes e referências ao journal durável. Fetch sob demanda dos detalhes de filhos e outputs. Não truncar contexto do modelo nem histórico durável para resolver custo de UI.',
'Executar stream longo/time grande e medir retained heap pós-handover. Limites da UI não perdem timeline durável, erro, tool result ou resubscription.',
['src/client/lilka/hooks/useConversationStream.ts:1046','src/client/lilka/hooks/useConversationStream.ts:292','src/client/lilka/utils/stream-event-state.ts:406'])
add(23,'Frontend tasks','P2','Código confirmado','Observadores de tasks atualizam estado por evento',
'useLiveTaskProgress faz setState por evento de execução/mensagem. Manager deduplica subscriptions de rede e limpa ao sair, mas cada listener reduz estado. React batching de um turno não assegura um commit por frame entre eventos separados.',
'Muitos eventos/tasks simultâneos podem manter UI ocupada mesmo com transporte compartilhado.',
'Fila de redução semântica por task e flush visual coalescido; terminal força último flush. Limitar detalhes renderizados e preservar sequência/deduplicação.',
'Burst com múltiplos observadores: subscription única por task, commits limitados por cadence, último evento exibido e limpeza completa após unmount.',
['src/client/lilka/features/task-workflow/hooks/useLiveTaskProgress.ts:240','src/client/lilka/features/task-workflow/hooks/useLiveTaskProgress.ts:280'])
add(24,'ACP processos','P1','Código e logs','Abrir conversa pode aquecer primary e standby sem prompt',
'Hook chama ensure ao montar. Servidor prepara primary e até um standby bem-sucedido; candidatos falhos podem ser tentados sequencialmente. Heartbeat 30 s idle/1 s busy mantém sessões; TTL 90 s só expira sem heartbeat. Não há cap global de sessões nesses caminhos. Logs reais anteriores registraram spawns/falha/retry sem mensagem enviada.',
'Processos e estado de providers consomem recursos antes da intenção de executar. Multiplica por conversas/escopos. CPU/RAM reais por provider não foram medidos.',
'Inicializar no primeiro envio, ou warm-up explícito condicionado a orçamento e intenção. Desativar standby especulativo por padrão, limitar pool global/per provider e expirar idle mesmo com UI aberta. Reusar sessão válida preservando identidade/credencial.',
'Abrir chat sem enviar não cria processos no modo econômico. First-token latency e taxa de reutilização medidas; pool nunca supera cap; alternar escopo/fechar chat libera sessão sem interromper execução ativa.',
['src/client/lilka/hooks/useAcpWarmSession.ts:136','src/server/lilka/messages/domain/services/acp-warm-session.service.ts:96','src/server/lilka/messages/domain/services/acp-warm-session.service.ts:289'])
add(25,'ACP memória','P1','Código confirmado','stderr cresce sem teto por conexão',
'acp-stream concatena stderr vitalício numa string, inclusive warm connections; discovery também concatena. Após prompts, pode relogar toda a string acumulada. Código equivalente existe no bundle instalado. Volume real excessivo do usuário não foi medido.',
'Provider verboso ou falho pode crescer RAM/logs indefinidamente. O risco se multiplica por processos aquecidos.',
'Ring buffer de bytes/linhas, contadores de descartes e logs incrementais/rate limit. Quando necessário, spool rotacionado com política explícita e redação. Preservar trecho recente útil ao diagnóstico.',
'Fixture emite stderr contínuo por tempo limitado: heap e logs atingem platô; Unicode não corrompe; últimas linhas e contagem original disponíveis; nenhum segredo em saída de teste.',
['src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:1123','src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:1223','src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:803','src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:2501'])
add(26,'ACP processos','P1','Reproduzido isolado','kill marca sinal enviado como se processo tivesse terminado',
'Cleanup comum envia SIGTERM ao filho direto, sem await de exit, grace/SIGKILL ou garantia dos descendentes. Fixture real exclusiva ignorando SIGTERM: child.killed=true, exited=false e alive=true; segunda chamada do manager não resolveu. Cleanup de teste usou SIGKILL no PID exclusivo e confirmou exit. Não foi confirmado provider real vazado.',
'Wrapper, filho resistente ou descendentes podem continuar consumindo recursos após a sessão ser removida do mapa de ownership.',
'Separar signal-sent de exited. Aguardar exit com grace period, escalar somente o processo/grupo pertencente à sessão e confirmar encerramento. Não matar processos por nome. Preservar ownership para retry e aguardar teardown durante shutdown.',
'Fixtures cooperativa, SIGTERM ignorado, wrapper com neto e falha de spawn: nenhum PID exclusivo remanescente; processos de outras sessões intactos; shutdown conclui dentro do timeout.',
['src/server/lilka/messages/outbound/adapters/acp-process-manager.adapter.ts:59','src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:1378','src/server/lilka/messages/domain/services/acp-warm-session.service.ts:339'])
add(27,'ACP inicialização','P2','Código e logs','Retry, fallback e standby podem amplificar lançamentos',
'Conexão tenta até três vezes em falhas transitórias com atrasos de 500/1.500 ms. Fallback/standby acrescentam tentativas. Logs de 21/10 mostram warm spawn, kill ~20 s depois, warning de retry e posterior outro provider. Não foi demonstrado loop infinito.',
'Picos repetidos e startup de chat mais lento quando configuração/provider falha. Retry útil não deve ser removido indiscriminadamente.',
'Orçamento total por operação, classificar erro recuperável, circuit breaker/backoff por provider e nenhum standby especulativo em falha. Expor causa/tentativas. Cancelar espera e tentativa quando intenção do usuário terminar.',
'Fixture indisponível respeita número/tempo máximo e não deixa processos; provider recuperável retoma; nova credencial/configuração invalida bloqueio corretamente.',
['src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts:1064','src/server/lilka/messages/domain/services/acp-warm-session.service.ts:96'])
add(28,'Agentes e dados','P2','Código confirmado','Geração carrega histórico completo antes de limitar contexto',
'GenerateConversationStream busca em paralelo histórico durável completo e histórico de contexto ativo, ambos sem take/paginação. countUserMessages também carrega histórico completo para contar usuários. Uma janela posterior limita entrada do modelo, não elimina materialização local. Hoje há 36 mensagens no banco.',
'Custo por turno aumenta com histórico e se multiplica com filhos/conversas. Contexto descartado pode já ter sido carregado, hidratado e mantido em RAM.',
'COUNT no SQL para contagem, leitura por cursor/janela e projeções distintas para contexto versus histórico durável. Manter recuperação/compaction/proveniência com acesso lazy ao necessário, sem perder âncoras de retomada.',
'Fixtures longas e com compaction: bytes/rows lidos por turno limitados ao necessário. Validação de resume anchor, revisões excluídas, checkpoints e contexto final equivalente.',
['src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts:384','src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts:1043','src/server/lilka/messages/outbound/adapters/messages.repository.adapter.ts:51'])
add(29,'Agentes e times','P2','Código confirmado','Contexto de diálogo e plano inteiro crescem com o time',
'answeredPairs acumula perguntas/respostas de todos workers e reconstrói histórico para cada resposta. Há até oito round-trips por worker, sem orçamento agregado por time nesse caminho. Coordenador carrega/parseia/serializa plano JSON inteiro em cada update de worker, incluindo resultados acumulados.',
'Memória e serialização locais crescem com tamanho do time/diálogo. Texto cumulativo pode crescer quadraticamente; janela posterior do modelo não elimina construção local.',
'Orçamento agregado de diálogo e contexto incremental/resumido com referências duráveis; separar status/resultados de workers do JSON de plano. Evitar reserializar resultados finalizados em cada atualização. Preservar causalidade/proveniência.',
'Variar workers e perguntas: medir bytes reconstruídos/serializados por atualização e tokens efetivos. Não perder resposta ask_parent, bloqueio, receipt nem resultado final.',
['src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:710','src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:973','src/server/lilka/messages/domain/services/acp-team-coordinator.service.ts:52'])
add(30,'Medição e observabilidade','P1','Falha reproduzida','Macrobenchmark existente não inicializa com dependências atuais',
'Execução original falhou: Nest não resolve DatabaseReadinessService em DesktopHealthController; LocalBootstrapState também precisa de provider. Fixture temporária adicionando esses providers permitiu medir. Harness cobre providers/models/user-settings, não todos os agentes. Comparação histórica informou runtime diferente e ficou inconclusiva.',
'A aprovação antiga do harness não garante que ele mede a versão atual, e números de health não representam performance de agentes/SQLite completo.',
'Atualizar wiring do harness em tarefa de implementação, incluir cenários agents/teams/ACP stub/journal/consumer lento e budgets de processo/bytes. Separar métricas import/bootstrap/post-listen/ready e TTFT/provider/tools/persistência/paint. Não mascarar DI com mocks de toda a aplicação.',
'Harness original deve rodar sem preload. Casos falhos retornam não zero; baseline comparável por runtime/hardware e versões. Métricas de startup cobrem a abertura completa, não apenas bootstrapMs do Nest.',
['test/performance/macro/macro-app.ts:61','test/performance/macro/macro-harness.ts:67','src/server/lilka/desktop-health.controller.ts:19'])
(out/'issues.json').write_text(json.dumps(issues,ensure_ascii=False,indent=2)+'\n')
intro='''# Lilka análise de consumo e plano de correções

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

'''
summary=['| ID | Prioridade | Área | Evidência | Problema |','| --- | --- | --- | --- | --- |']
for x in issues:summary.append(f"| [{x['id']}](#{x['id'].lower()}) | {x['priority']} | {x['area']} | {x['status']} | {x['title']} |")
sections=[]
for x in issues:
 refs='; '.join(f'[{r}]({root/r.rsplit(":",1)[0]}:{r.rsplit(":",1)[1]})' for r in x['refs'])
 sections.append(f"<a id=\"{x['id'].lower()}\"></a>\n\n### {x['id']} {x['title']}\n\n**{x['priority']} · {x['area']} · {x['status']}**\n\n**Evidência:** {x['evidence']}\n\n**Impacto:** {x['impact']}\n\n**Correção recomendada:** {x['fix']}\n\n**Validação de aceite:** {x['accept']}\n\n**Fontes:** {refs}.\n")
end='''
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
'''
md=intro+'\n'.join(summary)+'\n\n'+'\n'.join(sections)+end
(root/'docs/sdd/lilka-performance-audit-20261021.md').write_text(md)
# Standalone HTML, with only static DOM and filters; no dependencies, media or animation.
esc=html.escape
cards=[]
for x in issues:
 refs=' · '.join(f'<a href="{esc(str(root/r.rsplit(":",1)[0]))}">{esc(r)}</a>' for r in x['refs'])
 cards.append(f'''<article class="issue" id="{x['id']}" data-priority="{x['priority']}" data-area="{esc(x['area'])}"><div class="tag">{x['id']} · {x['priority']} · {esc(x['status'])}</div><h2>{esc(x['title'])}</h2><p class="area">{esc(x['area'])}</p><h3>Evidência</h3><p>{esc(x['evidence'])}</p><h3>Impacto</h3><p>{esc(x['impact'])}</p><h3>Correção recomendada</h3><p>{esc(x['fix'])}</p><h3>Validação de aceite</h3><p>{esc(x['accept'])}</p><details><summary>Fontes no código</summary><p class="sources">{refs}</p></details></article>''')
html_doc='''<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lilka análise de consumo e correções</title><style>
:root{color-scheme:light;--ink:#172631;--muted:#4b626e;--line:#dce4e8;--accent:#085e69}*{box-sizing:border-box}body{margin:0;background:#f3f6f7;color:var(--ink);font:16px/1.65 system-ui,-apple-system,sans-serif}main{max-width:1100px;margin:auto;padding:48px 26px 80px}header{padding-bottom:24px;border-bottom:1px solid var(--line)}h1{font-size:36px;line-height:1.15;max-width:800px;letter-spacing:-1px}h2{font-size:23px;line-height:1.35;margin:10px 0}h3{font-size:15px;margin:24px 0 4px;color:var(--accent)}p{margin:6px 0 16px}.eyebrow,.tag{color:var(--accent);font-size:13px;font-weight:750;letter-spacing:.05em}.muted,.area{color:var(--muted)}.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin:26px 0}.stat,.issue,.note{background:white;border:1px solid var(--line);border-radius:12px;padding:22px}.stat strong{font-size:31px;display:block;line-height:1.3}.stat span{font-size:14px}.note{border-left:5px solid var(--accent);margin:20px 0}.toolbar{position:sticky;top:0;z-index:2;display:flex;gap:10px;flex-wrap:wrap;background:#f3f6f7;padding:16px 0;border-bottom:1px solid var(--line)}input,select{font:inherit;padding:10px 12px;border:1px solid #b5c5cd;border-radius:7px;background:white;color:var(--ink)}input{flex:1;min-width:210px}.issue{margin:20px 0;scroll-margin-top:100px}.sources{font-size:13px;overflow-wrap:anywhere}a{color:#07556d}summary{cursor:pointer;font-size:14px}.footer{margin-top:30px;font-size:14px;color:var(--muted)}[hidden]{display:none!important}@media(max-width:650px){main{padding:28px 16px}h1{font-size:29px}.stats{grid-template-columns:1fr}.stat strong{font-size:26px}}@media print{.toolbar{display:none}.issue{break-inside:avoid}body{background:white}main{max-width:100%}}
</style><main><header><div class="eyebrow">LILKA · AUDITORIA DE PERFORMANCE · 21 OUTUBRO 2026</div><h1>Consumo evitável no startup e na execução de agentes</h1><p>Inventário de 30 problemas, riscos e decisões com evidências, correções recomendadas e critérios de aceite. Análise do app instalado e do código, com reproduções locais isoladas.</p><p class="muted">As correções ainda não foram implementadas. Os ensaios de agentes usam classes reais com dependências mock; não representam custo de modelos externos.</p></header><div class="stats"><div class="stat"><strong>80–137%</strong><span>CPU do processo gráfico na tela inicial visível, sem interação</span></div><div class="stat"><strong>40 workers</strong><span>iniciados simultaneamente pelo líder em reprodução isolada</span></div><div class="stat"><strong>185 testes</strong><span>passaram; 1 ignorado. Macro original falhou em DI.</span></div></div><div class="note"><strong>Direção definida para fundos</strong><p>Preferir estáticos e remover pré-visualizações de fundos. Uma animação só permanece após comprovar baixo consumo com FPS/resolução limitados. Speed e opacity menores não garantem isso.</p></div><p>O startup medido levou <strong>21,58 segundos</strong>. O carregamento de skills faz N+1 sem índice; times amplificam execução e filas; o frontend prepara snapshots e repete parsing antes do batching. Não foi comprovado leak real nem medida rotação de ventoinhas.</p><p><a href="../../lilka-performance-audit-20261021.md">Abrir relatório completo com metodologia, resultados e matriz de validação</a> · <a href="measurements.json">Medições</a> · <a href="issues.json">Inventário estruturado</a></p><div class="toolbar"><input id="q" type="search" aria-label="Buscar problemas" placeholder="Buscar por agente, CPU, journal, ACP…"><select id="priority" aria-label="Prioridade"><option value="">Todas as prioridades</option><option>P1</option><option>P2</option></select><span id="count" aria-live="polite">30 itens</span></div><section>'''+''.join(cards)+'''</section><p class="footer">Base a2b13ec2f com alterações locais preexistentes. Evidências e scripts acompanham este arquivo. Sem bibliotecas externas, animações ou chamadas de rede.</p></main><script>const q=document.querySelector('#q'),p=document.querySelector('#priority'),items=[...document.querySelectorAll('.issue')];function filter(){let n=0;for(const el of items){const ok=(!p.value||el.dataset.priority===p.value)&&el.textContent.toLocaleLowerCase('pt-BR').includes(q.value.toLocaleLowerCase('pt-BR'));el.hidden=!ok;if(ok)n++}document.querySelector('#count').textContent=n+' de '+items.length+' itens'}q.addEventListener('input',filter);p.addEventListener('change',filter);</script></html>'''
(out/'index.html').write_text(html_doc)
print(json.dumps({'issues':len(issues),'priorities':{p:sum(x['priority']==p for x in issues) for p in ['P1','P2']},'markdownBytes':len(md.encode()),'htmlBytes':len(html_doc.encode())}))
