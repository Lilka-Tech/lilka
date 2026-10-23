# Frontend V31 — implementação, evidências e limites de aceite

Este adendo registra uma revisão de código e dos artefatos já preservados. Não altera o plano, o inventário de issues, a matriz de cenários ou o status consolidado. A CI final de 182 arquivos estava em execução na elaboração deste documento; seu resultado ainda não está aceito aqui. Nenhum app, teste, build ou benchmark foi iniciado nesta revisão.

## Fundos estáticos e remoção das prévias

`src/client/lilka/features/appearance/backgrounds/BackgroundCanvas.tsx` resolve os identificadores antigos para CSS estático. O componente ativo produz um `div` com `data-background-renderer="css-static"`; não cria canvas, WebGL, timer ou `requestAnimationFrame`. As escolhas antigas continuam legíveis, com uma representação estática. `BackgroundManager.tsx` não monta renderizadores para produzir prévias e não oferece os controles de velocidade/intensidade sem efeito.

Esta afirmação corresponde ao caminho ativo dos fundos, não à ausência de RAF em toda a aplicação. `ReactBitsBackground.tsx` e componentes históricos de efeitos ainda existem no repositório, mas a busca de referências em `src/client` não encontrou consumidores desse componente fora de sua própria definição. Não se deve confundir código histórico presente com um efeito montado na tela.

O teste `test/unit/client/lilka/features/appearance/static-backgrounds.dom.test.tsx` cobre contextos reais do frontend e a ausência de renderizadores no seletor. Os smokes de fundos estáticos executados em versões anteriores continuam evidência histórica. A repetição completa das campanhas na fonte final ainda depende da pipeline atual; este adendo não promove automaticamente essa evidência anterior para V31.

## Histórico, narrativa e detalhes de journal

A fonte canônica preserva o conteúdo narrativo. Quando as partes são externalizadas, a mensagem conserva uma referência explícita e versionada, com `executionId`, watermark e tipo de proprietário. Referências de tarefa incluem `taskInputMessageId`. A UI não interpreta a referência como um transcript vazio.

`JournalTranscriptDetails.tsx`, integrado a `MessagesList.tsx` e `TaskExecutionHistory.tsx`, faz a consulta somente após abertura explícita. A página pública é identificada como `journal-redacted`; o texto informa a redação de segurança. Ela não é apresentada como o original bruto. O armazenamento canônico privado e os consumidores internos de contexto/exportação constituem outro contrato.

A UI mantém uma página de payload por vez, verifica mensagem/proprietário/fonte/representação/cursor e usa um lease de 256 KiB no orçamento residente. O `AbortController` invalida a consulta ao trocar página, fechar ou mudar o escopo. O fechamento desmonta `JournalPageView`; não apenas oculta seu DOM. O histórico de cursores tem limite de 256 entradas e permite reiniciar a navegação. A consulta imperativa evita guardar páginas inteiras no cache do React Query.

A evidência packaged V31 está em `candidate-v31-local-acp-native-pressure/`:

- `packaged-report.json`: qualidade funcional passou, desempenho permanece inconclusivo; cleanup confirmou 46 processos próprios e zero restantes.
- `acp-native-pressure.json`: 2.000 resultados nativos ACP de exatamente 4.096 bytes, total de 8.192.000 bytes somente de resultados; 6.004 partes e 4.002 batches. São eventos de provider ACP, não 2.000 efeitos executados por ferramentas Lilka.
- `journalDetails`: narrativa visível, referência versionada, três páginas `journal-redacted` e `closedDomReleased:true`. Os DOMs dessas páginas tinham 676, 482 e 4.972 bytes, respectivamente. O oráculo confere identidade, cursor, conteúdo e limites; o tamanho pequeno das três páginas não equivale a percorrer todas as páginas pela UI.
- `durableReopens`: os smokes preservam identidades, referências, ledger e conteúdo após reaberturas, além de verificar detalhes/exportação. A prova completa do journal e dos 2.000 resultados é SQL/exportação paginada; a prova de navegação visual é a amostra explícita de três páginas.
- `rawOrphanPressure`: outra lane, explicitamente seed de banco parado, com 6.003 partes, zero assistant antes do boot e duas recuperações. Não é denominada crash literal de provider. O run termina em `runtime_restart`, com `canResend=1` para ação explícita do usuário e sem redispatch automático.

`journal-transcript-details.dom.test.tsx` acrescenta testes locais de respostas de proprietário/fonte/representação incorretos, cursor inválido, cancelamento, troca de escopo e liberação do lease. Esses testes de componente complementam a UI packaged; não substituem o fluxo completo.

## Orçamentos e ciclo de vida de observadores

`resident-payload-budget.ts` estabelece 8 MiB por conversa dentro de 32 MiB globais de payload residente da UI. Esses limites são créditos lógicos conservadores, não uma medição nem um limite da RAM física do processo. Incluem os consumidores que adquirem leases; não autorizam afirmar que todo o heap do Chromium está limitado a 32 MiB.

`stream-presentation-budget.ts` limita a admissão de eventos para a apresentação incremental. Ao atingir o limite, a UI torna a apresentação explicitamente diferida e mantém o caminho durável recuperável. Não há autorização para cortar silenciosamente o conteúdo canônico.

`SharedGenerationActivityManager` compartilha a consulta de atividade entre consumidores, pausa a atualização oculta e invalida trabalho antigo por epoch/abort. O último unsubscribe limpa timers, listeners e atividade retida. `TaskLiveSubscriptionManager` compartilha assinaturas por tarefa e mantém cursores com `executionId`, sequence e partIndex. `TaskProgressVisualStore` compartilha a redução e o agendamento visual, limita IDs de deduplicação e rejeita epochs retiradas. O compartilhamento é por instância do renderer: duas janelas distintas não demonstram um cache JavaScript compartilhado.

A residência de consultas de apresentação tem liberação após o último observador, em `presentation-query-residency.ts`. O editor principal usa importação tardia e `automaticLayout:false`, com `ResizeObserver` próprio somente durante atividade. Isso preserva o modelo e alterações não salvas ao ocultar a superfície. Não se afirma que todos os componentes Monaco do produto seguem essa mesma implementação: há outros editores, como `PlainTextMonacoEditor`.

O orçamento e a recuperação durável não significam que todos os créditos precisam zerar com o chat ainda aberto. O relatório V31 conserva aproximadamente 275 KiB no ring `conversationLive` e o crédito do próprio observador de diagnóstico é declarado em `observerRequest`. Depois de navegar realmente para `about:blank`, a lane exige conexões do foreground zeradas e os estágios de trabalho estabelecidos pelo oráculo liquidados. Esses números não comprovam, sozinhos, vazamento de heap nem devolução de RSS ao sistema operacional.

## Medição de janela e comparação ainda pendente

`native-window-v31/` preserva os probes do original `J9Htby` e candidato `f0FBtI`, ambos aprovados, com cleanup 15/0 e 17/0. Eles comprovam o mecanismo visível → minimizado → restaurado em janelas de um segundo. Não satisfazem as observações de 60 segundos.

O harness compara os estados nativos com o DOM separadamente. O DOM pode continuar `visible` quando a janela nativa está minimizada. Antes e depois da fase visível, exige janela não minimizada e visível. O controlador valida PID, startTime, executável e window ID da instância própria; a disponibilidade desse controle não implica foco foreground comprovado.

O perfil preparado para M02 usa 60 segundos visível, 60 minimizado e 60 restaurado, com settle antes das observações. O protocolo de comparação prevê dez pares alternados, vinte execuções. O p95 de inicialização não é publicado com menos de 30 amostras; permanecem os dados brutos, faixa, mediana e média dos deltas. A comparação repetida ainda não foi executada nem aprovada neste adendo. O controle adiciona Node inspector apenas ao harness idle e usa outer Seatbelt; não há equivalência de flags com produção nem inferência causal do host compartilhado.

Antes das janelas, a fixture ACP de conversas concluídas é desconectada deliberadamente e sua saída é verificada. O relatório identifica `completed-turns-fixture-disconnected` e não alega medir o pool de provider ativo. O baseline imutável declara somente uma readiness probe exata, separada dos dois turnos de negócio; o candidato não recebe esse opt-in. Os testes focados recentes são sete de idle e sete do controlador de comparação, executados em invocações separadas. Não representam uma CI global nova.

## Aceites que continuam abertos

1. Resultado da CI final atual e repetição das campanhas na mesma fonte final. Aprovação de CI não substitui a aceitação packaged de cada variante.
2. Comparação repetida de inicialização, latência, CPU e memória com dez pares e as três janelas de 60 segundos. Nenhuma redução de RAM física está concluída a partir dos limites lógicos ou dos probes curtos.
3. Campanhas atuais de histórico longo, detalhes mistos, isolamento/cancelamento, observadores e demais variantes da matriz; as aprovações de versões anteriores permanecem identificadas como históricas até repetição ou aceite explícito de proveniência.
4. Soaks atuais de 10/30/60 minutos. O soak de 60 minutos V16 é evidência histórica e não comprova estabilidade da fonte V31.
5. Gates de plataforma: Windows e Linux precisam das compilações/execuções nativas e do isolamento H01 completo correspondente. A lane separada de download com Electron Session não aprova todo o Work Browser packaged; inner Chromium, GPU e runners nativos mantêm seus limites de cobertura.

Não se declara nenhuma das 38 famílias de cenários globalmente aprovada a partir deste adendo. As nove tarefas frontend U01–U09 possuem alterações e validações locais, mas a aceitação integral depende das variantes e medições ainda pendentes, não apenas da presença do código.

## Adendo V32 — seleção e histórico 100/1.000/10.000

Os três probes packaged foram executados pela orquestração principal e passaram após uma correção exclusiva do harness. A fonte do produto e os hashes dos bundles app/server permaneceram iguais. Os artefatos estão em `candidate-v32-local-history100-abHTWi/`, `candidate-v32-local-history1000/` e `candidate-v32-local-history10000/`.

| Variante | Execução | Linhas finais persistidas | Cleanup próprio/restante |
|---|---|---:|---:|
| 100 mensagens | `abHTWi` | 102 | 20/0 |
| 1.000 mensagens | `A5q5i8` | 1.002 | 21/0 |
| 10.000 mensagens | `obxkBH` | 10.002 | 19/0 |

A geometria real confirmou o problema da ação antiga: o elemento `<p>` começava em x=48 e tinha largura 824, portanto seu centro era x=460. O texto terminava em x=193,9296875. O duplo clique padrão no centro do parágrafo atingia espaço vazio, fora dos caracteres. A ação corrigida mediu os retângulos do text node, confirmou `elementFromPoint` no mesmo elemento e usou duplo clique nativo em x=120,96484375. Não criou uma seleção programática, não alterou estado React e não modificou o componente do produto.

Nas três execuções, o oráculo encontrou exatamente `HISTORY_INDEX_00001` em uma marca ativa da mensagem e confirmou a disponibilidade da ação de comentário. O harness remove o foco da busca por Tab antes de medir a geometria. A tentativa negativa anterior `oMFwGf` permanece preservada como falha da ação de seleção do harness; não foi apagada nem convertida em aceite.

As lanes também confirmaram paginação de 100 linhas por janela, navegação para páginas anteriores/seguintes quando aplicável, busca do marcador exato, retorno à página mais recente, checkpoint preservado e um envio normal cujo contexto contém os marcadores exigidos. O resultado final e a contagem SQL exigem somente um novo turno usuário/assistant e um dispatch. A lane de 10.000 mensagens valida a população inteira por SQL e contexto, mas navega apenas uma amostra limitada de páginas pela UI, além da busca; não alega percorrer visualmente as cem páginas.

O registro `validated-v32-local-prefix-and-history.json` documenta a reutilização de nove campanhas anteriores não afetadas, com identidade exata de fonte/app/server, e a repetição das três variantes de histórico afetadas. Isso é uma decisão de proveniência registrada, não uma alegação de que as nove campanhas foram novamente executadas depois da correção geométrica.

A CI de 184 arquivos foi iniciada após esse freeze e ainda estava pendente nesta atualização. As seis campanhas locais restantes, a matriz de integração, upgrade, idle, soaks atuais e comparação repetida continuam dependentes da sequência de validação principal. Os três resultados de histórico fecham estas variantes locais específicas; não aprovam globalmente as famílias de cenários nem o plano completo.
