# Auditoria de agentes internos, subagentes e times — 2026-10-21

Escopo: leitura do código backend, execução de classes reais com dependências mock e testes unitários locais. Nenhum serviço externo, modelo, processo de agente externo ou escrita no banco real. Nenhuma alteração em src. Os ensaios medem mecanismos e escalabilidade, não CPU de uma sessão real de agentes.

## Achados comprovados

### 1. Fanout inline sem controle de concorrência ou backpressure (prioridade alta)

`src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:786-790` chama `driveWorker()` imediatamente para cada `spawn_subagent`. `workerTasks` é apenas um Set de acompanhamento (`701-705`), sem admissão, fila ou semaphore. Cada time tem seu próprio Set e canal; não há orçamento global compartilhado nesses caminhos. O limite de profundidade 3 (`102`, `158`, `900`) e de tool steps 8 (`103`, `499`) não limita quantas tool calls cabem em um único step. O SDK usa stepCountIs em `src/server/lilka/messages/outbound/mappers/ai-stream.mapper.ts:139-141`.

Prova com o método real `runLeaderCoordination` e streams mock: uma resposta de líder contendo 40 chamadas spawn iniciou 40 workers simultâneos (peakActive=40). Isso ocorre sem depender de latência ou consumo de um provedor. Escala com quantidade de chamadas e com o número de times simultâneos. Profundidade finita não impede largura elevada.

O canal (`subagent-executor.adapter.ts:58-86`) usa `buffer.push` sem limite de eventos/bytes ou bloqueio de produtores. Os drivers de workers (`925-928`) continuam drenando seus streams enquanto o consumidor externo está pausado. Prova: após consumir apenas 1 evento e pausar 30ms, 40 workers já produziram 4.000 eventos de 1KiB; fila reteve pelo menos 4.094.976 bytes de payload, fora overhead. Após liberar os workers e drenar, 4.041 eventos consumidos e activeAfter=0. Não houve vazamento residual neste caso cooperativo. `shift()` também desloca elementos, risco adicional sob backlog grande.

### 2. Polling ACP repete validação de TODO time por CADA worker (prioridade alta)

`src/server/lilka/messages/domain/services/acp-team-coordinator.service.ts:148-162` mantém waitForWorker; enquanto processing, cada worker chama `validate(plan)` e aguarda 500ms. `validate:62-87` consulta settings, parent, project, caller, duas listas de grants e percorre leader+todos workers. Para cada target lê definição/modelo (`src/server/lilka/agents/domain/services/native-delegation-target.ts:5-37`) e chama `agents.queryAgentById`. Portanto um round de W workers faz O(W²) validações/hidratações, além do inspect de receipt.

Ensaio chama validatePlan real uma vez por worker, com repositórios mock contados:

| Workers | Chamadas repositório/settings | Hidratações de agente | Total mínimo |
|---|---:|---:|---:|
| 1 | 10 | 3 | 13 |
| 4 | 64 | 24 | 88 |
| 16 | 640 | 288 | 928 |
| 40 | 3520 | 1680 | 5200 |

Cada hidratação pode executar várias queries reais, portanto não chamar a coluna total de número SQL real. Tampouco assumir exatamente 2 rounds/s: o intervalo de 500ms ocorre após a validação e o trabalho aumenta a duração do ciclo. A ordem de crescimento foi reproduzida sem DB real.

O plano completo é armazenado em um JSON. `update:52-58` carrega, parseia e serializa novamente o plano completo em cada mudança de worker. Resultados presentes aumentam o custo proporcional ao total acumulado do time. É custo adicional comprovado por leitura, sem benchmark específico.

### 3. Replay de eventos sem limite por bytes/eventos (prioridade média)

`src/server/lilka/messages/domain/services/conversation-generation-run.service.ts:838-848` guarda todo chunk em run.events. A limpeza (`229-248`) limita a 200 runs COMPLETOS e TTL5min (`187-191`) e ignora runs ativos (`233`). Logo teto de quantidade de runs completos não estabelece teto de RAM: uma geração longa ou com tool results grandes retém todo payload; muitas gerações ativas também não têm esse limite. Eventos podem conter outputs de subagentes/times, ampliando retenção. Classificação: mecanismo comprovado em código; impacto real de RAM durante sessão de agentes não medido.

### 4. Contexto do diálogo líder-worker cresce com todas as perguntas anteriores (prioridade média)

`subagent-executor.adapter.ts:710,726` acumula answeredPairs; `973-1001` transforma TODOS pares em history para cada resposta seguinte. Existem até 8 round-trips por worker (`570,635`), mas não há teto agregado de pares por time. Com W workers e Q perguntas, memória cresce com WQ; texto reenviado cumulativamente pode crescer quadraticamente no número total de perguntas. Limites posteriores de janela de contexto podem reduzir o prompt enviado ao provedor; não eliminam a construção e retenção local observadas. Risco escalável, sem medição com modelo real.

## Limites e comportamentos já existentes

- Profundidade máxima3 e steps máximos8 para subagentes; máximo8 ask_parent round-trips por worker; espera ask_parent até5min (`subagent-executor.adapter.ts:102-109,570,635,1068`). São proteções reais, mas não orçamento de largura/bytes/time.
- `ConversationGenerationRunService:283-300` impede geração simultânea na mesma conversa. Não equivale a limite global entre conversas.
- Advisors têm ledger/budget de tentativas e concorrência (`advisor-boundary.ts:101-124`; `advisor-executor.adapter.ts:70-95`). Budget indexado por objeto callerAgent e runId, não recurso global do desktop. Não estender esse controle aos subagentes por inferência.
- Cancelamento inline une sinal externo com controller local (`subagent-executor.adapter.ts:683-687`) e no finally aborta, cancela perguntas e aguarda líder/workers (`858-863`). O ensaio cooperativo terminou com zero workers ativos e zero perguntas pendentes. Desligamento de operações que ignoram AbortSignal permanece dependente do executor/provedor.
- Dispatcher persistido retorna acknowledgement após até35s e mantém execução (`subagent-message-dispatcher.service.ts:167-177`), de forma intencional. Timeout de espera não significa encerramento do filho; gerações continuam custando recursos até conclusão/cancelamento.
- `ClosedAgentExecutorService` limita steps/effects/no-progress/timeout; a fábrica corrente de sessão fechada retorna null (`closed-conversation-session.service.ts:21-23`). Não apresentar sua lógica como responsável confirmada pelo caminho padrão atual.

## Testes e reprodução

Probe: `/Users/caleul/Documents/Work/Projects/lilka/docs/sdd/evidence/lilka-performance-audit-20261021/agents-probe.ts`.
Saída: `/Users/caleul/Documents/Work/Projects/lilka/docs/sdd/evidence/lilka-performance-audit-20261021/agents-probe-results.jsonl`.
Configuração de compilação local: `/Users/caleul/Documents/Work/Projects/lilka/docs/sdd/evidence/lilka-performance-audit-20261021/tsconfig.json`.
Executar do workspace: `bun /Users/caleul/Documents/Work/Projects/lilka/docs/sdd/evidence/lilka-performance-audit-20261021/agents-probe.ts`.

Testes existentes executados em5arquivos: subagent-executor.adapter, subagent-message-dispatcher.service, advisor-boundary, resumable-agent-executor.service e subagent-dialogue-coordinator.service. Resultado: **54 pass,0fail,159expect,819ms**. Cobrem comunicação/cancelamento/limites existentes; não invalidam os defeitos de escalabilidade reproduzidos.

## Recomendações, sem implementação

1. Admissão global por desktop e por time, com orçamento de filhos/tokens/bytes e fila cancelável; evitar apenas rejeitar tudo ao atingir concorrência, pois pai esperando filho pode produzir deadlock com slots mal definidos.
2. Canal de eventos limitado por bytes, await de produtores/coalescência de deltas e política para consumidor desconectado; replay durável/paginado em vez de todos chunks em RAM.
3. Validar autorização estrutural por ciclo compartilhado do time e checar somente estado/autorização afetados por worker; preservar invalidação de owner/grants e cancelamento. Reduzir polling por eventos ou backoff sem relaxar segurança.
4. Budget agregado de perguntas e contexto resumido/limitado do líder; metadados e resultados separados do JSON inteiro do plano.

Nenhum desses caminhos foi observado executando no boot medido anteriormente (DB sem tasks e sem candidates). São achados de performance durante uso com agentes, distintos da causa de startup de skills já comprovada.
