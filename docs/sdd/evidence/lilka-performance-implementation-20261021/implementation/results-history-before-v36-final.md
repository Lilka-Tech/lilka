# Lilka — implementação e validação de performance

Data: 21/10/2026. Implementação e validação realizadas no workspace e branch atuais. O manifesto por task distingue código implementado, testes locais, fluxo empacotado e gates de plataforma/performance. As alterações não foram instaladas nem publicadas.

Referências: [auditoria](lilka-performance-audit-20261021.md), [plano](lilka-performance-implementation-plan-20261021.md), [evidências desta implementação](evidence/lilka-performance-implementation-20261021/implementation).

## Estado atual — V36 em validação completa

Esta seção prevalece sobre os registros históricos abaixo. O typecheck global V36 passou em 22/10/2026, sem novas exclusões ou supressões. O build executado tem fingerprint `3f03bd76e7c7780ca72b8f2746b791d2bd89e153030d679feb7fd47079510f96`, app SHA256 `1d4b75ea3d5171e76053f1874a3515e1a2b1e61896efe2cca54c782640bc5f9c` e servidor SHA256 `598a0361047cf58ef1b1a9966ee99e836df69e6ca195d2357ae86a38a6df39f4`. A primeira tentativa do typecheck detectou duas listas inferidas como `never[]`; as anotações explícitas `string[]` corrigiram o erro. O log negativo foi preservado.

O candidato incorpora PERF-58 (revisão do cache correspondente aos bytes publicados), PERF-59 (limpeza de emojis sem alterar timestamps de projetos já nulos) e PERF-60 (remoção conservadora e limitada de staging com propriedade comprovada após morte do processo). Os testes focados desses domínios passaram, e o runner passou 41 contratos de restart, conexão travada e descarte tardio. A aprovação da fonte atual depende das campanhas empacotadas e do CI completo com 199 arquivos; resultados anteriores permanecem históricos.

A sequência em execução inclui três variantes reais de startup com interrupção/relocação, 17 campanhas da matriz, 20 campanhas locais, upgrade do original, CI completo, idle diagnóstico, soaks independentes de 10/30/60 minutos e dez pares R02 com janelas de 60 segundos visible/minimized/restored. Os resultados serão associados aos hashes da fonte e dos bundles efetivamente executados. Nenhum resultado futuro está contado como aprovação.

Não houve instalação nem publicação. O aceite empacotado continua limitado ao modo de diagnóstico com Seatbelt externo e sandbox interno Chromium desativado, em host compartilhado. Configuração Chromium de produção, isolamento geral de loopback, execução nativa Windows/Linux, PTY/TCC, GPU, energia e termal têm gates próprios. Ausência de suporte não conta como aprovação.

## Erro macOS reportado

O relatório enviado identifica `Lilka` PID 6926, parent `bun` PID 6901, iniciado pelo executor local desta análise em 21/10 às 08:48:18. O processo terminou com `EXC_BREAKPOINT (SIGTRAP)` antes de iniciar o backend. O stderr correspondente registra `FATAL: electron_main_delegate_mac.mm:65 Unable to find helper app`.

A cópia empacotada continha os helpers. A política Seatbelt de teste negava a consulta de metadados dos diretórios ancestrais necessários para o Electron localizar os helpers. A correção permite somente `file-read-metadata` nos ancestrais dos diretórios declarados como legíveis. A negação da leitura dos dados pessoais permanece ativa.

Outras incompatibilidades do executor ficaram visíveis depois dessa correção: reinicialização do sandbox interno Chromium sob Seatbelt herdado e socket singleton criado no diretório temporário global. O executor agora define `MAC_CHROMIUM_TMPDIR` no diretório privado, permite sockets Unix apenas nesse diretório e testa a negação de um socket externo. Não há alteração da configuração do aplicativo instalado.

O modo funcional explícito `--outer-seatbelt-only` conserva Seatbelt externo e passa `--no-sandbox` somente ao processo de teste. Não existe fallback automático. Esse modo não valida a segregação interna do Chromium, GPU nem performance equivalente ao produto. A aceitação correspondente requer um runner isolado que permita a configuração normal do Chromium.

A execução posterior concluiu quatro turnos pela UI, iniciou backend próprio e encerrou todos os processos registrados. O `SIGTRAP` não reapareceu nessa execução. Isso verifica a correção do crash observado no executor; não demonstra que qualquer crash independente da instalação pessoal tenha a mesma causa.

## Isolamento e baseline

Os subprocessos recebem HOME, DB, cache, workspace e temporários privados; o ambiente é uma allowlist sem credenciais herdadas. A política bloqueia rede externa, leitura de `.env`, acesso a `securityd`, escrita fora da raiz e as portas dos serviços locais padrão inventariados. Probes Node verificam negações reais (`EPERM`/`EACCES`) e loopback/sockets privados positivos. O uso de Bun para inferir negação de rede foi descartado porque transforma alguns erros em `ECONNREFUSED`.

Limites: não há usuário de sistema separado nem allowlist completa de todos os possíveis serviços loopback. O perfil usa banco novo e recusa novos endpoints locais padrão não inventariados. Não usa ACPs/modelos reais; os transportes são fixtures HTTP e stdio, com scripts e oráculos explícitos.

A baseline funcional usa o bundle original e fingerprint `909ab09d2a79c1a912785ffdc7203432a28dc4eca9811ccb6fa6e6774685f13f`. Antes de modificar o produto, foram preservados e comparados 3.062 itens de fonte e 863 itens do bundle. Os hashes do original antes/depois e da cópia coincidem. O snapshot fica em `dist-harness-baselines/`, ignorado pelo Git; os hashes são evidência de integridade local, não assinatura de identidade. O executor de referência imutável para futuras comparações ainda não está implementado.

Uma tentativa intermediária registrou `UNSCRIPTED_PROMPT` antes de o produto repetir o envio e concluir os turnos. O executor reprovou essa tentativa, mesmo com texto final correto. Ela não tinha ainda o diagnóstico limitado do payload rejeitado; a causa específica desse evento não foi demonstrada. O run posterior com diagnóstico ativo não reproduziu o erro. A validação do candidato deve preservar essa reprovação estrita e registrar qualquer recorrência, sem esconder falhas com retry do teste.

O smoke validou dois turnos HTTP e dois ACP pela interface, via backend, adapters reais e SQLite em arquivo. Um oráculo separado abre o SQLite em modo de leitura e verifica ordem, conteúdo, conclusão e IDs de execução. A fixture ACP mantém uma sequência global entre processos para não aceitar repetição ou reordenação quando o produto reinicia o ACP entre turnos. Autenticação cloud, ferramentas, times e captura nativa não integram esse smoke básico.

## Resultados por domínio

| Entrega | Resultado verificado | Limite do aceite |
| --- | --- | --- |
| H01 | Probes de rede/arquivos/sockets e ownership de processos | macOS; não usuário separado nem isolamento geral de loopback |
| H02/H03/H04 | HTTP via SDK real, ACP stdio, dados determinísticos, erros/cancelamento/barreiras | Famílias mínimas; não todos os protocolos/provider/modelos |
| H05 | Quatro turnos UI → backend → adapter → fixture → SQLite; time com quatro workers e ferramentas reais | Captura/cloud, restart e cancelamento de time pendentes |
| H06/H08 | CPU/RSS amostrados; falhas de métricas não viram zero; avaliador exige pares e orçamentos congelados | Footprint físico/energia e baseline estatística de produção pendentes |
| D01 | Índice `skillId` e hidratação em lotes de 500 IDs | Aceite integrado ao bundle candidato ainda em validação |
| D02 | Escopo aplicado antes de materializar os pacotes | Parcial: metadata/paginação/lazy content ainda pendentes |
| D03 | Marcador persistido evita releitura de conteúdo em disco; corrupção/remoção/revisão invalidam cache | Parcial: ainda hidrata pacotes no SQLite e percorre metadados |
| D04 | Reconciliação única e zero escrita no ciclo sem mudanças | Medição isolada; regressão empacotada ainda em validação |
| U01 | Fundos estáticos CSS e remoção das pré-visualizações; apply pela UI conferido no SQLite | Candidato 74fd passou: 14 itens de catálogo, zero previews, `rb-aurora` sem animações; GPU/idle estatísticos pendentes |
| U05/U06 | Snapshot no flush, cache de output por revisão e parser incremental | Testes e E2E básicos passaram; markup ambíguo mantém fallback legado com rescan explícito |
| U02/U03 | Polling compartilhado/adaptativo e editor lazy retido após primeira abertura | Testes locais e smoke empacotado passaram; perfil de CPU/idle de produção pendente |
| U09 | Estado de progresso por task compartilhado, flush por frame/fallback e latch terminal | Parcial: hook local validado; cache de kanban/cloud e orçamento agregado de detalhes pendentes |
| P02 | Ring de 64 KiB e logs incrementais somente de metadados | Adapter + stdio real de fixture: 1 MiB recebido, 64 KiB retido, 13 bytes novos no segundo turno e zero relog no terceiro |
| P03 | TERM → espera de exit real → KILL → deadline; cleanup aguardado pelo adapter | Parcial: direct child; descendentes arbitrários e Windows Job Objects pendentes |
| N01 | Ignores antes da recursão, dedup lexical e coalescência no watcher persistente | Parcial: fixture de 10 mil arquivos passou; watcher nativo, regex/roots ancestrais/global cap pendentes |

O candidato `74fd1493e52cf408f0a922c3ee6f14358ef7f807862dc0463255bc11aa39ab2e` passou no smoke expandido: HTTP/ACP com dois turnos cada, fundos e pai → líder → worker → síntese. O oráculo confirmou três chats, três resultados concluídos e dois recibos. Cleanup confirmou 15 processos registrados e zero restantes. A segunda fatia mudou fontes; o guard recusou corretamente uma tentativa com bundle desatualizado antes de iniciar o app. O candidato 2 abaixo foi reconstruído e validou quatro workers paralelos.

As tasks não mencionadas continuam pendentes. A entrega de uma fatia não fecha todos os critérios da task correspondente.

## Medições reproduzidas

Dados sintéticos representativos: 1.028 skills, 8.056 arquivos e 45.119.058 caracteres ASCII. São medições de uma execução isolada, sem intervalo de confiança; os tempos não devem ser apresentados como aceleração estatística do app completo.

| Operação | Antes | Candidato privado |
| --- | ---: | ---: |
| Skills completas: SELECTs | 1.029 | 4 |
| Skills por projeto: SELECTs | 1.029 | 3 |
| Bootstrap sem alterações: conteúdos de arquivos comparados | 100 | 0 |
| Três escopos sem mudanças: reconciliações | 6 | 3 |
| Três escopos sem mudanças: escritas / transações | 18 / 18 | 0 / 0 |

Os JSONs mantêm tempos, contagens e manifesto. O cenário D03 usa o perfil pequeno de 10 skills/100 arquivos, não o dataset representativo completo.

## Validação e limitações

Baseline de fundação: 30 testes/232 assertions em cinco arquivos sob isolamento; 16 testes/63 assertions em quatro arquivos de contratos do orquestrador. Esses contratos são executados fora do sandbox filho porque precisam criar e inspecionar os subprocessos isolados. A suíte do domínio de dados no checkout passou 31 testes/106 assertions.

O typecheck global foi encerrado pelo limite do executor: RSS de 2.082 MiB excedeu o orçamento de 2.048 MiB. Não é um typecheck aprovado nem prova de erro de tipos. Cinco módulos novos passaram no typecheck focado (buffer ACP, terminate helper, watcher scope, shared activity manager e lazy surface); isso não substitui o typecheck global. Não elevar o orçamento silenciosamente para mascarar o consumo da ferramenta. O runtime, frontend Electron e pacote macOS arm64 do candidato 74fd foram construídos com sucesso. Os hashes estão em `candidate-build-receipt.json`; a execução está em `quality-candidate-expanded.json`. O pacote é local, sem assinatura/notarização de distribuição.

Performance estatística continua inconclusiva: host com outros trabalhos, modo Chromium distinto do produto, ausência de footprint físico e de repetição controlada. Não atribuir aos fundos, isoladamente, toda a atividade das ventoinhas.

## Próxima rodada de análise

Executar o bundle candidato com os mesmos scripts, dados, viewport e invariantes do original. Conferir todos os terminais e cleanup, não somente o texto da resposta. Expandir os cenários por ferramentas, subagentes e times, com barreiras para consumidor e SQLite lentos, cancel/grant em corrida, reconexão/restart e ACP resistente.

Permanecem pendentes: D05 (histórico SQL), U04/U07/U08 (guests/markdown/histórico), A01–A06, P01/P04 e N02. Antes do aceite global R01, concluir admissão com suspensão do pai sem deadlock, budgets globais de filas/journal/replay/contexto, paginação, processos descendentes e lifecycle nativo. Rodar pares independentes em ambiente dedicado com flags de produção, medir footprint e overhead da instrumentação e aplicar os budgets congelados. Nenhum cenário obrigatório ausente, unsupported ou inconclusivo deve contar como aprovado.


## Segunda fatia — evidências locais

U09 compartilha a redução semântica e o transporte por task, usa um flush visual por frame com fallback e entrega terminais imediatamente. Dois componentes React observando a mesma task receberam 100 eventos em turnos separados sem renderizar por evento; renderizaram apenas no flush. A timeline terminal permanece terminal com chunks tardios e continua conectada até o watermark; uma nova identidade de execução volta a running. O unsubscribe encerra observação, não cancela a task. A janela de IDs vistos tem limite de 4.096; não substitui o contrato completo de cursor do journal. A retenção de detalhes ainda usa os limites anteriores de linhas/payload, não um budget agregado global.

A revisão independente encontrou o latch ausente para terminais vindos da timeline. O caso foi corrigido e testado no store e no hook montado. A revisão do Monaco também encontrou que `updateOptions({automaticLayout:false})` não desliga o observer interno na versão instalada; a implementação foi corrigida para usar `automaticLayout:false` desde a construção e um ResizeObserver próprio conectado somente enquanto visível; a desconexão ignora callbacks tardios.

N01 permanece uma fatia do watcher persistente: preserva eventos `add` e `change` distintos na coalescência para não ocultar modificações dos subscribers configurados apenas para mudanças. O contrato atual não tem callback de delete; os testes não inventam leitura de arquivo removido. Nenhum watcher persistido estava ativo na auditoria original, portanto não atribuir a essa correção uma redução medida do startup pessoal.


## Candidato 2 e revisão crítica

O candidato 2 foi reconstruído integralmente (runtime, frontend Electron e pacote macOS arm64) com fingerprint `79df1ffba3a80f993d19d9c8902dcc610567a6fe3b28daabba67334408728651`. O recibo registra SHA-256 do asar `3d6a15acfd290499ebe662f991a1e97d94905aa6c590fef2deda26397597c62f` e servidor `1cc855f67e7800ee8e60d16047e42d21910a4a9fb5effbf4113e86c7b87f1a8c`. Não foi instalado em `/Applications`.

A regressão da fundação passou 45 testes/2.735 verificações sob política privada de SO. Os contratos do orquestrador passaram 18 testes/74 verificações. Esses conjuntos não devem ser somados às execuções anteriores como se fossem testes únicos. O watchdog do watcher passou 12 testes/336 verificações no executor isolado; symlink externo e troca de arquivo por symlink são rejeitados antes da emissão. Ainda há TOCTOU entre a validação e uma leitura posterior por subscriber; não é uma sandbox geral de filesystem.

O smoke do editor inicialmente falhou por três pressupostos do harness: textarea auxiliar de IME focado em vez de NativeEditContext; espera de texto sem normalizar os espaços NBSP renderizados pelo Monaco; e entrada com pontuação que produz mais de um grupo de undo. Os testes mantiveram essas falhas como reprovações. A versão corrigida aguarda o conteúdo, usa o alvo real de edição por UI, digita um grupo e exige conteúdo completo original após undo. Não chama setters do modelo nem altera o reducer para fabricar resultado.

A revisão independente fortaleceu o oráculo de times: valida o par prompt/resultado de cada worker e a identidade do run nos receipts e na resposta, rejeitando permuta de entradas e respostas de outra execução. Quatro testes/29 verificações passaram com positivos e negativos. As quatro barreiras precisam estar simultaneamente ativas, sem worker concluído, antes de liberar respostas; texto final isolado não demonstra paralelismo.


## Aceite funcional do candidato 2

A execução `quality-candidate-v2-expanded.json` passou com fingerprint/asar/servidor conferidos antes de abrir o app. Cobriu dois turnos HTTP e dois ACP pela UI com durabilidade conferida no SQLite; o Monaco real ausente antes do primeiro uso, edição preservada ao esconder/voltar, undo restaurando todo o texto original e disco sem escrita; 14 fundos no catálogo sem previews, preset legado convertido em DIV/CSS estático, zero animações de fundo/canvas e apply pela UI persistido.

O time com quatro workers usou oito requisições HTTP roteirizadas via SDK real. As quatro barreiras estavam simultaneamente ativas antes de qualquer worker concluir. O oráculo independente confirmou pai → líder → quatro folhas, seis resultados concluídos, cinco receipts, pares exatos prompt/resultado e IDs de execução consistentes. O cleanup confirmou 19 PIDs registrados e zero restantes. O run durou 13,75 s; esse número é diagnóstico, não benchmark de produção. Não cobre cancelamento/restart de times, nem workers em subprocessos próprios; os workers internos rodam no backend e usam o servidor HTTP fixture.

U02 nos contadores determinísticos de 60 s reduziu duas observações idle de 82 para 5 consultas; sem IDs ou com janela oculta, de 41 para zero. Esses contadores verificam a política de polling, não uma porcentagem de redução de CPU do Electron.

As falhas intermediárias do harness do editor foram preservadas nos logs de diagnóstico; nenhuma foi reclassificada como sucesso. O resultado final continua `quality-passed-performance-inconclusive`, com `productionFlagsEquivalent:false` e footprint físico não suportado. O typecheck global continua sem aceite por exceder o limite de memória.


A revisão do runner corrigiu também dois caminhos de vazamento: `browser.close()` agora tem deadline de 3 s e nunca impede a tentativa de cleanup do supervisor; falhas durante setup entram no `finally`, encerram os recursos já retornados e preservam o erro original e de cleanup. Os contratos cobrem CDP que nunca resolve, rejeição de CDP/supervisor e falhas de criação do supervisor/plataforma. Uma factory que rejeite antes de devolver seu recurso ainda é responsável por limpar a alocação parcial interna.

Há uma falha preexistente no teste amplo de reasoning cumulativo (`a`, `ab`, `abc`): ele espera `abc`, enquanto o reducer original preservado produz `aababc`. Ela foi demonstrada também na referência anterior e não é tratada como regressão corrigida; as suítes focadas desta fatia passaram. O build concluído não substitui o aceite global de tipos.

Regressão final após o fortalecimento dos oráculos e cleanup: **46 testes/2.740 verificações** sob política privada e **22 testes/93 verificações** de contratos do orquestrador passaram, sem falhas. Os logs `final-foundation-v3.log` e `final-host-contracts-v3.log` substituem as contagens anteriores para esta revisão; não são somas de casos únicos entre execuções.

Repetição final após o ajuste de cleanup: `quality-candidate-v2-final.json`, resultado `quality-passed-performance-inconclusive`, 17 PIDs registrados, zero restantes. Todas as verificações funcionais expandidas passaram novamente. Essa repetição é regressão funcional, não amostra estatística de performance.


## Continuação: budgets, journal, replay e histórico

Esta seção substitui o estado das linhas antigas da tabela acima para as tasks citadas. As evidências anteriores permanecem para rastrear as revisões testadas; seus hashes não representam o bundle atual.

| Domínio | Implementação e evidência | Restrição da conclusão |
| --- | --- | --- |
| A01 | Leases de inferência desktop/time/provider 8/4/4; fila256; journal de admissão SQLite; SDK doStream/doGenerate, ACP e Copilot. Pai aguardando filho/pergunta não ocupa slot de inferência. | Cap1 com diálogo real SDK e fanout1/4/16/40 testados com fixtures; não benchmark de inteligência. |
| A02/A04 | Canal1MiB/8MiB global, journal4MiB global, input+pending+inflight contabilizados; um write em voo, flush100ms, backpressure aguardado, oversize/IO falham explicitamente. | Cancelamento acorda consumidor/produtor; I/O sem ACK continua cobrado até encerrar. |
| A03 | Replay4batches/página com guard64KiB no SQL, cursor epoch/sequence/partIndex, source ranges e offsets de texto. | SQLite restart/commit-live/gap/epoch/A→AB cobertos; prefixo provisório não é chamado de confirmado. |
| A05/A06 | Workers normalizados com CAS; validação de grants por ação; perguntas/outcomes persistidos antes de wake; orçamento agregado reserva bytes de controle para cancelamento. | Resultado terminal não é substituído por receipt atrasado; restart não redispara geração. |
| D02/D03 | Catálogo SQL de metadados com busca/paginação; revisão de pacote por triggers inclui escritores SQL diretos; warm não hidrata conteúdo; fonte revogada/malformada bloqueia materialização. | Stat do filesystem continua necessário para detectar corrupção. Diretórios prévios de skills revogadas não são apagados automaticamente; os consumidores internos revalidam a fonte. |
| D05 | COUNT SQL, incoming excluído pelo ID, histórico ativo separado do canônico; checkpoint válido evita carregar histórico completo; revogação força reconstrução. | Contexto sem checkpoint ainda precisa da história elegível exigida pela política, sem take arbitrário. |
| U04 | Guests limpos inativos limitados a3, montagem estável, proteção dirty/audio/download; sinais do preload conferidos pelo host. | DOM/contrato validados; matriz nativa completa de guests ainda depende do tier Electron. |
| U07/U08/U09 | Blocos Markdown concluídos estáveis; páginas100 e busca SQL; histórico2MiB/live4MiB;8MiB por conversa/32MiB global; tarefa visual240KiB e kanban50. | Documento canônico preservado em SQLite. Range raw16KiB requer revelação explícita porque uma página isolada não garante redação de segredo que cruza fronteira. |
| Export | Uma leitura SQL para spool NDJSON privado imutável; descoberta de segredos antes de publicar; redação na segunda passagem do spool. Cap2,128MiB/export/512MiB global, cancel aborta e cleanup mantém ownership até confirmação. | Sem Blob/concat do histórico inteiro no renderer. Falha de cleanup retém quota e bloqueia nova admissão. |
| P01/P04 | Idle econômico sem standby, pool4, cap global8 subprocessos; deadline60s de setup, retry500/1500ms, circuit breaker e cleanup tardio singleflight. | Deadline de setup termina após conexão; não mata prompt silencioso por timer de setup. |
| P03/N01 | Teardown de grupo POSIX exclusivo e descendentes observados; watchers canônicos/ancestrais compartilhados e buffers limitados; árvore100mil arquivos. | Double-fork hostil antes da observação e Job Objects Windows não foram validados neste Mac. |
| N02 | Captura direta somente da janela macOS selecionada, sem gerar thumbnails de todas; limites de bytes/pixels/tempo e limpeza privada. | Fixture de adapter não comprova pixels, AX nem autorização nativa; gate continua separado. |

Revisão independente encontrou e corrigiu: incoming duplicado na leitura canônica tardia; checkpoint manual com fonte revogada; bypass de revisão de memória pelo cache warm; pool/retry com cleanup pendente; export com leitura mutável entre descoberta de segredo e envio; metadados gigantes fora da projeção de histórico; tarefas legadas carregando outputs completos apenas para encontrar vínculo. Cada correção ganhou fixture do caminho afetado.

O typecheck global usa TypeScript5.9.3 sem exclusões ou suppressions, com limite explícito de4GiB para a análise do monorepo. O comando canônico é `LILKA_TEST_MAX_RSS_MIB=4096 LILKA_TEST_TIMEOUT_MS=180000 bun test/scripts/run-bounded-command.mjs node --max-old-space-size=3584 node_modules/typescript/bin/tsc --noEmit --incremental false --pretty false`. A tentativa antiga limitada a2GiB morria antes dos diagnósticos e não foi contada como sucesso.

A validação de consumo em produção permanece condicionada: o Electron normal não consegue reinicializar seu sandbox interno sob o Seatbelt herdado deste executor. O modo funcional externo não é equivalente em flags. CPU/GPU/footprint físico/energia e regressão estatística não podem receber PASS a partir desse modo. O runner falha fechado e registra essas métricas como inconclusivas; nenhum percentual de redução de ventoinhas/CPU foi inferido dos testes de contrato.


## Aceite integrado da continuação — candidato v5

Bundle `61586c3f3a23e5ccd71089ed9ad2654ac3c9dc1bece2da3ac8b1e7afc2daa21e`: HTTP2/ACP2 pela UI, time com4workers, Monaco lazy/edição/undo, fundos sempreview/animação, renderer descarregado enquanto backend continua→replay deAB uma vez, cancelamento e reinício no mesmo SQLite. O restart materializou o prefixo confirmado como mensagem failed de identidade estável; a execução seguinte só começou após envio explícito. O oráculo abriu SQLite em leitura independente e verificou mensagens, journal e runs. Cleanup:25processos próprios confirmados encerrados,0restantes. Fanout16 também passou em campanha separada, incluindo caps e resultados/receipts por worker.

A fixture estrita reprovou um reenvio oculto750ms após restart. A UI agora exige reenvio explícito porque um reinício não prova se efeitos de ferramentas aconteceram antes da falha. O teste de hook confirmou ausência de novo dispatch durante1s e reenvio apenas após ação; o E2E observou1,5s de quiescência antes do próximo envio. A falha original e os retestes estão preservados, sem retry que transforme uma falha em sucesso da mesma execução.

A coleta nativa de CPU foi conferida contra `process.cpuUsage`. A versão inicial interpretava ticks de `ri_user_time` como nanossegundos e subestimava CPU neste Mac; foi corrigida com `mach_timebase_info` e teste quantitativo. Os valores de CPU dos runs anteriores à correção são inválidos como medida, mesmo quando seus oráculos funcionais são úteis. O sampler de longa duração mantém um ring de1200 amostras e continua aplicando budgets após preenchê-lo; totais de falhas e picos observados são mantidos separadamente. Footprint é o valorOS por processo e sua soma não representa alocação física exclusiva.

O candidato v5 funcional não fecha R01: a configuração continua `outerSeatbeltOnly`, e a matriz SC tem variantes locais ainda em execução, além dos gates externos. A suíte congelada anterior passou434testes/76arquivos; a ampliação atual acrescenta fixtures de fanout, schemas, browser, soak e cancelamento enfileirado. O manifesto CI foi ampliado e sua execução posterior deve ser lida separadamente; não se somam retestes como se fossem uma única suíte.


## Continuação validada — candidato v8 e revisão de retenção

O candidato v8 (`b75a300187b38a1b11cc4a8a73bbbb41e5010e1a13029fbfbb81bfcfe934f28b`) passou no typecheck global TypeScript5.9.3 com limite explícito4GiB, sem exclusões/supressões. Bundle e recibo foram conferidos contra fonte antes/depois do build. O pacote permanece no checkout; não foi instalado.

A campanha integrada `candidate-v8-expanded/packaged-report.json` validou HTTP2/ACP2, time4, fundos estáticos, Monaco real/undo, perda do renderer com replay, cancelamento e restart no mesmoSQLite. Guests preservaram estado dirty, respeitaram3limpos e limparam registros após rotas; áudio real foi protegido ao tocar e liberado após pausa. Cleanup confirmou46processos próprios encerrados,0restantes. Download nativo permanece pending: o Electron recusou o contexto CDP comprovado antes de reconhecer a configuração. Não houve fallback para outro contexto.

`candidate-v8-two-teams40` validou80workers, em dois times simultâneos. Pico observado4requisições no provider e2por time, com20ondas, identidades/pares prompt-resultado e receipts conferidos. Cleanup17processos,0restantes. `candidate-v8-queued-cancel` confirmou que cancelar a geração na fila não enviou requisição ao provider (`sentAt:null`), manteve a geração já ativa e produziu estado terminal explícito. Cleanup14processos,0restantes.

`candidate-v8-startup-representative` semeou pelaAPI1.028skills/8.056arquivos/45.119.058bytes sintéticos. Catálogo em11páginas/455.176bytes sem conteúdo; warm reopen preservou hashes. Corrupção privada deum pacote foi reparada pela inicialização. As três variantes de índices aditivos (`original-index-layout`, `partial-index-upgrade`, `already-indexed`) migraram preservando hashes canônicos. São transformações de índices em banco privado completo, não prova de todos os schemas históricos. Cinco restarts;48processos encerrados,0restantes.

A campanha de diálogo cap1 falhou com `DIALOGUE_WORKER_EXECUTE_TOOL_NOT_EXPOSED`: a fixture concedia apenas ferramentas de spawn, filtradas no worker, e omitia `ask_parent`. A correção usa concessão explícita pelaAPI e mantém o oráculo estrito; a falha original está preservada em `candidate-v8-dialogue-failed`. O reteste empacotado continua obrigatório.

A revisão independente encontrou retenção ainda ilimitada em `ConversationGenerationRunService.events` e na fila de `node:events.on` por subscriber lento. Esse achado invalida qualquer afirmação anterior de RAM totalmente limitada para gerações. A correção está em implementação: janela limitada com índices absolutos, orçamento agregado, notificação sem fila de payload e ressincronização explícita pelo journal/histórico durável. O candidato v8 é evidência funcional dos casos acima, não o build final dessa correção.

O runner CI agora captura antes/depois fonte de produto, manifest e todos os testes registrados; alteração ou ausência reprova com `CI_INPUTS_CHANGED`. Cinco testes/27asserções provaram mutações apenas em repositório temporário. A próxima suíte completa precisa atestar inputs idênticos.


### Par diagnóstico de idle preservado

A referência original arquivada foi realmente aberta em banco privado novo, com fonte e inventário completo do bundle conferidos por pinSHA256. Após o prelude HTTP2/ACP2, o preset legado `rb-aurora` ficou30,10s em Projects:17,97sCPU somados dos cincoPIDs estáveis,59,69% de um core. O candidato v6 no mesmo modo observado ficou30,05s:0,4566sCPU,1,52% de um core, zero canvas/animações decorativas. A soma de footprint final foi996.268.872→642.734.848bytes; soma porprocesso não representa alocação física exclusiva.

É um único par diagnóstico com sandbox Chromium interno desabilitado explicitamente sob Seatbelt externo. A diferença observada é consistente com a remoção do trabalho gráfico contínuo, mas não comprova redução estatística97,45% em produção, nem energia, GPU ou ventoinhas. Aceleração gráfica/software pode mudar o efeito. Evidência `idle-original-vs-candidate-v6-diagnostic.json`; original `a18SC0`, candidato `3IljLY`. Flags de produção, medições repetidas e janela oculta nativa permanecem gates separados.


### Validação atual — V32 (rodada final em execução)

Fonte `0d89420b5067f924ba182590f7780851ed952107bf27c053e2aaf483d9379b17`. Typecheck global sem exclusões adicionais e build empacotado passaram. A rodada inclui PERF-57: os caminhos de canal, janela live, retenção e journal contam bytes sem construir JSON; reasoning reserva a substituição antes de concatenar. São 24 testes focados e revisão independente, com limites de bytes preservados.

O CI V31 foi mantido como tentativa negativa: 182 arquivos executados, 1.023 testes aprovados e quatro falhas no oráculo legado. A migração acrescentava três colunas NULL; o expected independente agora inclui exatamente essas colunas e mantém a verificação de todos os dados anteriores, com negativos de corrupção e backfill indevido. Nove testes da matriz passaram após a correção. Isso não representa uma nova falha de migração demonstrada.

O CI V32 de 183 arquivos e a sequência completa de campanhas, upgrade, soaks independentes e comparação pareada permanecem em execução/pedentes. Não são aceites antecipados. Os probes nativos de janela dos pacotes original e V31 validam somente o mecanismo de medição; suas janelas curtas não substituem M02 de 60 segundos. O relatório final deve citar os resultados atuais e conservar os gates de plataforma/produção não executados.

## Registro V32 anterior à instrumentação de startup

### V32 — registro histórico

Esta seção prevalece sobre os registros históricos abaixo. Fonte congelada `0d89420b5067f924ba182590f7780851ed952107bf27c053e2aaf483d9379b17`; app `1d4b75ea3d5171e76053f1874a3515e1a2b1e61896efe2cca54c782640bc5f9c`; servidor `d6e85030e83262d904dea766eed7559c0a4435156f87cc29deed69a5ab5c3909`. Nenhuma alteração foi instalada ou publicada.

- Typecheck global e build V32 passaram. Não foram acrescentadas exclusões nem suppressions.
- A última suíte completa passou 184 arquivos e 1.036 testes, sem falhas e com attestation unchanged. Correções posteriores somente no harness exigem nova execução completa antes das medições finais.
- As 18 campanhas locais passaram no mesmo bundle, incluindo cancelamento, restart, replay, ACP fixture, banco fisicamente cheio, históricos de 100/1.000/10.000 registros, workflow, grants, watchers e outputs grandes. A campanha de limites de time validou a recusa do SDK antes do dispatch, ausência do filho proibido, líder indisponível sem fallback e recibos separados de mensagens canônicas por provenance verificada. Todos confirmaram cleanup zero; negativos continuam preservados. A revisão acrescentou campanhas complementares de catálogo, Markdown, teclado e scroll antes da consolidação.
- A carga nativa de 2.000 resultados de 4 KiB passou: 6.004 partes, 4.002 lotes, exportações integrais e duas reaberturas após SIGKILL, sem redispatch; cleanup zero. O intervalo observado entre último RAW e terminal canônico foi 700,8 ms. É uma observação individual sem atribuição causal; a reabertura de geração já concluída não prova crash ativo desta mesma carga.
- Permanecem em execução planejada a matriz atual de 16 campanhas, upgrade, idle diagnóstico, soaks independentes de 10/30/60 minutos e série R02 de dez pares. Nenhum resultado V16/V27/V31 substitui essas verificações atuais.

Resultados empacotados usam `quality-passed-performance-inconclusive`: Seatbelt externo, sandbox interno Chromium explicitamente desativado e host compartilhado. Instalação pessoal e dados permanecem intactos. Os 38 cenários não possuem aceite global integral. Isolamento geral de loopback, configuração Chromium de produção, execução nativa Windows/Linux, PTY/TCC, GPU/energia/termal e gates de produção continuam discriminados, sem conversão de unavailable em aprovação.

