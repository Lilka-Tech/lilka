# Etapa 4 — delegação ACP para agentes nativos persistidos

## Contrato implementado

O ACP permanece um executor externo. Ele não recebe um `ModelEntity` fictício nem herda um modelo nativo inexistente. O bridge MCP expõe execução de agentes nativos persistidos, no mesmo projeto pertencente ao principal capturado, mediante grants `kind:advisor` explícitos.

| Capacidade ACP | Contrato | Execução |
| --- | --- | --- |
| `spawn_subagent` | `invocationId`, `targetAgentId`, `prompt` | Uma chamada limitada ao agente persistido selecionado. Usa engine, prompt, grants e política próprios do alvo. |
| `spawn_subagent_team` | `invocationId`, `tasks:[{targetAgentId,prompt}]`, 1–3 alvos distintos | Valida todos os alvos antes de iniciar; executa membros em paralelo e aguarda o encerramento de todos. Falha de membro aborta os irmãos. |
| `ask_advisor_<nome>_<id>` | `invocationId`, `question` | Binding fixo ao alvo autorizado; nome estável por ID, compartilhado por catálogo/runtime. |

`send_task` mantém o contrato existente de handoff entre steps de agência. As schemas de spawn/team e o naming de advisors do runtime nativo permanecem separados e inalterados. O ACP não anuncia `submit_result` ou outras declarações sem executor no bridge.

## Autoridade e contexto

- Exige projeto explicitamente pertencente ao principal atual; `ownerId:null` não concede autoridade sobre legado local.
- Revalida principal capturado, projeto do caller, grant do alvo, engine nativa hidratável, profundidade e ancestralidade antes da execução e antes de expor resultados.
- Leitura canônica de alvo ignora referências de modelo removidas. Se o próximo executor real é ACP, o alvo fica inelegível no catálogo e no runtime.
- Propaga projeto, workspace, conversa, run, principal e AbortSignal atual da geração, inclusive ao reutilizar conexão ACP. Filhos usam contexto/política próprios conforme `AdvisorExecutor` e a interseção de grants existente.
- IDs de filhos derivam da invocação. O caminho de agentes entra no `childExecution` efetivo; o runtime nativo reconstrói profundidade e ancestralidade, bloqueando ciclo/depth.
- A interface mostra a explicação ACP e schemas efetivos do catálogo. Projetos sem ownership e targets externos não são anunciados como executáveis.

## Persistência, replay e journal

`AcpDelegationInvocationEntity` registra recibos locais, com migration versionada no boot para bancos existentes, FK de projeto `ON DELETE CASCADE` e índice `(projectId,principalId,runId,callerId)` para budget. Backups do SQLite incluem a tabela. Recibos não são configuração portátil.

A reserva durável ocorre antes de iniciar filhos. A chave inclui projeto, principal, run, caller e invocationId; o hash inclui ferramenta e argumentos. A mesma chave com argumentos diferentes é rejeitada. O budget por alvo/run é contado duravelmente, incluindo tentativas incompletas, de modo que reconstruir discovery/conexão não reinicia o limite.

Resultados passam por `TraceRedactionService`. O envelope `success/invocationId/code` fica fora do conteúdo truncável; um resultado grande não transforma falha em sucesso. Prompts não são persistidos no recibo, somente hash e IDs de alvos. Replay de conclusão retorna o resultado redigido armazenado, sem nova geração. Um recibo ainda `running` após crash retorna `ACP_DELEGATION_RECONCILIATION_REQUIRED`, sem repetir ação.

Eventos `delegation.invocation.started/completed/failed/cancelled` têm identidade idempotente de caller/run/invocação. Em tarefas, usa `ensureTaskTrace`, preservando `debugTraceId`, status e `executionAttemptId` atuais; não reabre nem abandona o trace pai. Eventos de filhos também retornam pelo stream ACP.

## QA executado

`test/integration/server/lilka/messages/acp-native-delegation.integration.test.ts` usa Nest/SQLite reais, subprocesso ACP sintético e MCP real. Somente a fronteira de geração é `MockLanguageModelV3`; nenhuma conta/provider externo, CLI pessoal ou credencial foi usada.

A jornada verifica spawn, equipe de dois membros e advisor; engine/prompt próprios sem modelo no pai ACP; cancelamento que aborta ambos os modelos e fecha os streams; journal idempotente; replay após fechar e reabrir o backend SQLite sem incrementar gerações; reserva com falha de journal seguida de restart, sem reexecução; conflito de argumentos; alvo não concedido; depth; principal trocado/forjado; ownership legado nulo; modelo órfão com fallback ACP; preservação de attempt da tarefa; erro síncrono antes do iterator encerrando irmão ativo; envelope de falha após truncamento; redaction e cascade de recibos ao excluir o projeto.

Lote final atual: **50 testes, 228 assertions, zero falhas**, em seis arquivos (integração, catálogo, advisor executor, workspace bridge, agent invocation e DOM de capacidades). `bun run typecheck` e `git diff --check` passaram. Manifest: 1499 arquivos, 1388 batches. Resultados sanitizados em `phase4-harness-tests.log`.

O caso de falha síncrona usa barrier explícita de fault injection para iniciar o irmão antes da falha do segundo; mantém guard real e assert de fechamento. O caso de resultado grande também controla a ordem de produção/falha. Assim os critérios não dependem da ordem do scheduler.

## Outbox de hooks

Implementação e provas pertencem ao root e estão em `phase4-outbox.md`. A revisão independente verificou que recovery entrega apenas diagnósticos e nunca executa ações. Apontou a separação necessária entre arquivo ausente/I/O transitório e JSON inválido, além de aguardar recovery no shutdown; o root informou correções e testes causais, incluindo SIGKILL real. Esta seção não substitui os resultados detalhados daquele artefato.

## Limites de prova

Esta etapa comprova o protocolo ACP/MCP e execução nativa determinística, não o comportamento de uma CLI externa autenticada. O schema nativo não foi convertido em schema ACP. O contrato de equipe ACP é um grupo limitado de agentes persistidos; não inventa um coordenador com modelo herdado. Recibo desconhecido jamais autoriza replay automático.


## Fechamento humano de recibos desconhecidos

A administração do agente ACP, aba Capabilities, apresenta recibos com hash, runId, IDs dos alvos, timestamp e estado. A consulta é paginada (máximo 50), filtrada por principal/projeto/caller e não expõe resultados ou prompts. O cursor também é validado nesse escopo. A ferramenta `inspect_delegation` consulta metadados apenas do caller/run atual e não concede execução, alteração ou retry.

O botão de encerramento aparece somente em recibo `running` sem execução ativa neste processo. `ConfirmDialog` mantém foco, Escape e retorno de foco; cancelar não escreve. A confirmação avisa: “Encerrar o recibo não desfaz efeitos e não autoriza reexecução.” A API exige a confirmação literal e faz CAS de estado/timestamp dentro da transação serializada. Revalida o principal e exige ownership estrito; rejeita invocação ainda ativa, timestamp obsoleto e segunda conclusão. O estado final é `reconciled`, resultado desconhecido, `success:false/ACP_DELEGATION_RECONCILED_UNKNOWN`; não afirma falha do efeito e conserva o budget. O audit contém somente principal, timestamp, resolução fixa e ausência de autorização de reexecução. Não há replay automático.

A integração real ampliada passou **65 assertions**: active deny, CAS obsoleto, fechamento único, replay após fechamento sem geração, preservação de alvos/budget, consulta sem write e negação de conta B. O teste DOM adicional passou **18 assertions**: cancelamento, payload confirmado, troca A→B sem modal/cursor antigo, volta de página, correlação run/alvos e erro sem empty enganoso. Este DOM foi executado isoladamente por usar mock.module de service. O lote anterior de seis arquivos passou 50 casos/228 assertions. Typecheck passou após regeneração tRPC.

Fixture de QA UI independente: `bun test/scripts/phase4-delegation-receipts-ui-fixture.ts`; SQLite e metadata sintéticos em `/tmp/lilka-phase4-receipts-ui`, Vite 5177, backend loopback porta dinâmica. A fixture usa agente ACP sem execução e recibo sintético órfão; a integração acima é a prova separada de execução/restart reais. A validação Firefox da interface é conduzida pelo root e deve ser registrada separadamente, sem confundir DOM com navegador real.


### QA Firefox real e limpeza

Root executou Firefox headless contra a fixture HTTP/SQLite isolada. Cancelar preservou `running` e audit nulo; confirmar produziu `reconciled`, outcome desconhecido e audit com `noReexecutionAuthorized:true`. Após reload, a interface mostrou “Reconciled — outcome unknown” sem botão de encerramento. Root registrou zero erros de console. Resultado persistido verificado em `output/desktop-quality-closure-20261018/receipt-ui-result.json`; screenshots `output/playwright/phase4-quality/receipt-confirm.png` e `receipt-closed.png`.

Após a validação, somente a fixture própria de recibos foi encerrada (session 79664, processo bun 3452, portas 5177/63205). A pasta sintética `/tmp/lilka-phase4-receipts-ui` foi removida. Artefatos de evidência no workspace foram preservados; nenhum código produto foi alterado nesta conclusão.
