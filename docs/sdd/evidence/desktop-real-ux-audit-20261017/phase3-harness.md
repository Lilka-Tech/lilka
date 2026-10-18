# Etapa 3 — harness, MCP, Knowledge e Crônicas

## Escopo e camada de prova

Validação local com SQLite persistente descartável, servidor Nest real, SDK AI real e servidor MCP stdio real. Somente a geração do modelo e a identidade/corpo de Computer History são determinísticos. Não houve chamada a provedor externo, captura do histórico pessoal, uso do Cursor CLI, alteração de autenticação ou credenciais locais. Esta etapa não substitui o QA visual já registrado em `implementation-harness.md`.

## Defeitos reproduzidos e corrigidos

| Defeito | Reprodução e impacto | Correção | Aceite verificado |
| --- | --- | --- | --- |
| Erro MCP não aciona `OnToolError` | MCP SDK retorna `isError:true`; adapter lança; `ExecuteMcpToolUseCase` convertia a exceção em `{error}`. O classificador não interpretava essa resposta como falha explícita. Callback MCP ocorria, hook de erro não executava. | Envelope aditivo `{success:false,code,error}` para tool inexistente, servidor desconectado e execução falha. `error` redigido permanece compatível. Não foi ampliada a heurística para objetos de domínio com campo `error`. | Agente nativo real → SDK `execute_mcp` → subprocesso MCP → callback de retrieval Knowledge → erro → hook falha; próxima execução com hook reparado; terceira execução MCP bem-sucedida, sem hook de erro. Journal contém falha de tool e eventos do hook. |
| Falha de writer repete efeito de hook concluído | Injeção de falha somente em evento `completed`, com política retry: ação bem-sucedida era repetida como se a ação tivesse falhado. | Erros de `onEvent` viram `HOOK_EVENT_PERSISTENCE_FAILED` e não entram na política retry/fallback/continue da ação. | Writer falhando em `completed`: uma execução do efeito. Writer falhando no `started`, mesmo com continue: nenhuma execução nem avanço. Retry de falha real da ação continua coberto. |
| Task cancelada ainda publica Crônica | Geração determinística publicou; `CancelTaskUseCase` real marcou task `cancelled`; nova chamada de publicação ainda era aceita enquanto lease permanecia running. | `CurationSourceAccessService.authorize` exige task `running`. Publicação participa da mesma fila SQLite das transições terminais, mantendo autorização/evidência/publicação ordenadas com cancelamento. | Cancelamento real confirmado no banco; publicação tardia negada. `pending`, `completed`, `failed`, `cancelled` não autorizam acesso de curadoria. |
| Fixture de snapshot contamina testes seguintes | Novo teste de adoção concorrente deixava agência de outro projeto no DB compartilhado. Counts passavam de 2 para 3 e teste de projeção escolhia agência alheia. | Cleanup em `finally` da agência e dos dois projetos sintéticos. | Arquivo integral: 29 testes, 166 assertions, sem flexibilizar counts, idempotência, reapply ou projeção. |

## Evidências novas

### Agente nativo → MCP → Knowledge → hooks

Arquivo: `test/integration/server/lilka/messages/native-mcp-knowledge-hooks.integration.test.ts`.

A fixture usa a implementação real `AiAdapter`, substituindo apenas `AiPort` por `MockLanguageModelV3`. A tool não é simulada: o SDK executa `execute_mcp`, abre processo `test/fixtures/phase3-knowledge-mcp.ts`, troca mensagens MCP pelo transporte stdio e atende callback que invoca `KnowledgeRetrievalService` real. A fonte/version/chunk/binding são persistidos; `KnowledgeChunkRepository.replaceSourceChunks` indexa FTS. A resposta bem-sucedida chega ao próximo prompt do modelo com conteúdo e ID da citação. Agente sem binding e projeto divergente retornam zero citações. Grants e hook são persistidos no banco real. HTTPS e allowlist de produção permanecem ativos; a allowlist sintética de `bun` só existe durante o teste e é restaurada.

### Writer, confirmação ambígua e restart

O segundo teste do mesmo arquivo grava evento real e injeta perda do ACK após o append. A chamada falha de forma explícita; `flush` reenvia sem duplicar. O app fecha, reabre o mesmo SQLite e uma nova instância de writer recebe o mesmo evento: continua uma única linha, trace concluído. Isso prova recuperação de confirmação ambígua e replay idempotente de eventos persistidos.

Limite real: `pending` do writer é memória do processo. Um evento que não chegou a ser aceito pelo storage não tem outbox durável; queda abrupta nesse intervalo não foi convertida em promessa de recuperação. A execução agora interrompe com erro explícito e não repete silenciosamente o efeito. A fixture de `test/e2e/lilka/agency/tests/replay.e2e.test.ts` que cria outra tarefa não é prova de reinício de processo/replay do executor inteiro.

### Crônicas e consentimento

Arquivo: `test/integration/server/lilka/memories/phase3-chronicle-generation.integration.test.ts`.

O SDK gera chamada `publish_chronicle` usando o schema e handler reais registrados por `MemoryTools.registerAll`. `CurationSourceAccessService`, batch/claim/lease/evidência e `ChroniclePublicationService` são reais. A identidade ativa e leitura do corpo capturado usam seams sintéticos; nenhuma captura do SO é ativada. Publicação persiste entry classificada e referências no principal A. Troca para B, Chronicles desligado, Computer History desligado e cancelamento real negam a publicação. A contagem permanece uma Crônica e `captureState` permanece `disabled`.

A geração determinística comprova dispatch e publicação sob o contrato do SDK, não qualidade semântica de um LLM externo nem UI de consentimento do SO. Regressões existentes complementam: trigger reavalia consentimento em cada firing, extração por projeto independe de Chronicles, reassessment exige consentimento específico, leases antigas não recuperam autoridade e leitura paginada mantém escopo/budget.

## Comandos e resultados

- Lote principal: `bun test` com os 11 arquivos listados no resumo de evidências `phase3-harness-tests.log`: 44 testes, 293 assertions, zero falhas (inclui start-writer indisponível). O coordinator isolado também passou: 22 testes, 37 assertions.
- `bun test test/integration/server/lilka/projects/project-snapshot-comprehensive.integration.test.ts`: 29 testes, 166 assertions, zero falhas.
- `bun run typecheck`: concluído sem erro na repetição final (`/tmp/phase3-harness-typecheck-final.log`). Manifest regenerado: 1489 arquivos e 1378 batches.

## ACP: o que executa hoje e o que falta

`send_task` usa `AcpOrchestrationBridge`: aceita intent de rota autorizada dentro da agência, validado contra catálogo de steps, e pode encaminhar para um step com engine nativa própria. Isso difere das tools de delegação autônoma `spawn_subagent`/`spawn_subagent_team`.

O caminho atual para delegação autônoma é: `AiAdapter.buildSubagentDiscovery` → `AgentToolInvocationAdapter.invoke` → `SubagentExecutorContract` ou `AdvisorExecutorContract`. Essas tools são declarações `group:ai`, sem `execute` no registry. `WorkspaceToolDispatcher` despacha apenas `group:workspace` com handler. `ToolDiscoveryService.execute` requer `subagentDiscovery`, ausente em `AcpStreamAdapter.createWorkspaceBridge`; por isso a filtragem de capabilities evita anunciar tools inexecutáveis.

Para suportar ACP → filho nativo com configuração própria, é necessário:

1. Definir seleção de filho persistido/autorizado (`targetAgentId` ou advisor fixo). `spawn_subagent` atual recebe apenas papel/prompt e herda `ModelEntity` do pai; ACP não possui esse modelo. Não inventar provider/model nativo para representar ACP.
2. Expor callback de invocação no bridge com projeto, conversa, task, run, principal e ancestry capturados no servidor. Separar advisor de spawn no contrato para não exigir ModelEntity que advisor não utiliza.
3. Aplicar grants e profundidade também no callback, carregar engine/grants/contexto próprios do filho e propagar abort/resultado/spans/journal para o pai ACP. Impedir que o filho alargue autoridade ou reabra segredo do principal anterior.
4. Validar subprocesso ACP sintético → tool MCP → filho nativo → retorno ao ACP, negativa de agent/projeto, cancelamento durante filho, replay do callback com identidade estável e teardown sem órfãos.
5. Só então habilitar seleção/grants na UI e remover a filtragem de cada capacidade comprovada.

Não foi habilitado spawn ACP sem executor. A infraestrutura de bridge pode transportar essa invocação, mas não existe hoje um handle completo de delegação autônoma com esses contratos. Essa evolução requer implementação coordenada de contratos/runtime/UI e não é apenas atualizar a lista de tools.

## Revisão final de autenticação — correções P1/P2

A revisão de `main → preload → config` confirmou o mesmo origin validado para renderer e sidecar. Três defeitos adicionais de identidade foram corrigidos em `AuthContext.tsx`:

- Troca de conta limpa o principal local antes de consultar o perfil remoto. Preferências só iniciam quando o subject atual está vinculado à conta local; uma falha 503 no perfil B não conserva autoridade local A. `storage` com `key:null` também revoga sessão/principal.
- Fluxos de preferências pertencem ao subject e à geração de autenticação. Cada retorno assíncrono é revalidado antes da próxima gravação, timers antigos param e uma Promise antiga não limpa a sincronização nova. Resposta atrasada A não sobrescreve B.
- Renovação com 503, rede ou timeout mantém usuário/refresh token local, retorna `null` em vez de expor access token expirado e invalida a sessão remota. Retry posterior renova normalmente. Rejeição explícita 401/403 elimina a sessão e revoga o principal.

Teste causal DOM: `test/unit/client/lilka/features/billing/remote-session-auth.dom.test.tsx`, 16 casos; cobre troca A/B com profile 503, resposta tardia de preferências A, três falhas transitórias seguidas de recuperação, duas rejeições permanentes e limpeza de storage. O teste verifica ordem: revogação local ocorre antes da consulta de perfil.

Regressão final com caminhos exatos `./test/...` para auth DOM, API session, desktop auth, desktop config e config smoke: **51 testes, 201 assertions, zero falhas**. `bun run typecheck` e `git diff --check` concluídos sem erros. Um primeiro comando sem prefixo `./` também selecionou cópia histórica em `output/oauth-cloud-20261017/baseline-source` e falhou seis asserts de scripts antigos; o lote com paths exatos executou somente os cinco arquivos atuais e passou. Nenhum assert de produto foi flexibilizado.

Essa prova é da camada DOM/contratos locais com API simulada. O smoke packaged com JWT/API/PostgreSQL real é mantido pelo root e não é declarado concluído por esta suíte.

### Confirmação packaged com API/JWT/PostgreSQL reais

Após rebuild Auth do root, foi executado `LILKA_RELOAD_SESSION_FILE=<arquivo privado> node test/scripts/desktop-auth-reload-packaged-smoke.mjs`. **PASS**, sem interceptação de rotas nem chamada manual de sincronização de sessão.

A fixture `desktop-session-reload-fixture.ts` agora cria refresh sintético via `AuthSessionRepository` real (hash no PostgreSQL), permite renew protegido por token de controle para reruns e revoga somente as sessões do usuário sintético dessa fixture. O endpoint de indisponibilidade bloqueia também refresh com HTTP 503. Não há verificação externa Google/OAuth neste fixture; JWT e fluxo de refresh/API são reais.

Evidências: `phase3-auth-packaged-result.json` e `output/desktop-pending-resolution-20261017/auth-reload/result.json`. O pacote passou três reloads autenticados, indisponibilidade de sessão e recuperação por UI; depois access hint expirado recebeu **503**, preservou usuário e refresh local, manteve transporte sem ready e principal sidecar nulo. Após restore e `Connect / retry`, refresh **200** rotacionou a credencial via PostgreSQL, com exatamente uma sessão ativa. Revogação real desse usuário seguida de expiração recebeu **401**, apagou sessão local e principal sidecar; projeto local continuou consultável. Status observados: `[503,200,401]`.

Somente API de fixture `127.0.0.1:59401` foi reiniciada. API `59411`, worker `59412`, dados e credenciais pessoais não foram alterados. A fixture permaneceu disponível para teardown coordenado do root. Tokens ficaram em memória e arquivo privado modo 0600; artefatos contêm somente booleanos, códigos HTTP e contagens.
