# Baseline e ciclo integrado de memória — 2026-10-05

Workspace atual: `feature/action-surface`, HEAD `7b743c3f4`. Alterações anteriores do workspace preservadas. Evidência local; não representa CI, publicação ou uso de dados corporativos.

## Inventário requisito → implementação → prova

| Requisito | Implementação ativa | Prova local / limite |
|---|---|---|
| SQLite autoritativo, USER por conta, PROJECT por projeto | NativeMemoryStoreService, MemoryEngineAccessService, ScopedMemoryMcpGateway | native-memory.integration, memory-project-sharing-real.integration, memory-gateway-maintenance.integration |
| Principal exclusivamente por toggle | MemoryContextService + native_memory_settings; Project.injectMemoryContext | memory-context-toggle-matrix.integration: quatro combinações, persistência em SQLite e troca de conta durante leitura |
| Recuperação secundária explícita | MemoryEngineRetrievalService; MemoryContextService.retrieval; hook lifecycle executor | memory-context-injection-quality.service.test; toggle-matrix garante que secundária independe dos toggles e exclui principal |
| Extração após conclusão | ScopedLifecycleSink → HookReactionDispatcher → TypeOrmReactionExecutor → HistoryCurationService → candidatos/pipeline | hook-turn-memory-real-provider.integration: mensagens e fonte privadas, dedupe, SQLite em disco fechado/reaberto, projeção Markdown e gateway HTTP de produção |
| Hooks default/custom/desativados | LegacyHookStateMigrationSeed; HookConfigurationRepository | legacy-hook-state-migration.integration e hook-turn-memory-extraction.integration |
| Raízes padrão/dedicadas e sync opt-in | NativeMemoryProjectionService; MemoryStorePathService | native-memory.integration: raiz dedicada/symlink inválido, sync desligado e reativado, edição externa/conflito/tombstones |
| Escrita idempotente, CAS, outbox e retomada | NativeMemoryStoreService; MemoryEnginePipelineService | native-memory.integration: trigger de falha SQLite, corrida, outbox; pipeline.integration: candidato retomado e fonte removida bloqueada |
| Exclusão/revogação e privacidade | pipeline + history deletion/provenance services | pipeline.integration; history-provenance-deletion-race e history-deletion.integration devem continuar na regressão global |
| Auto melhorias | LearningSignalService; ImprovementProposalApplierService | Em revisão separada P2/P3/P4; aprovação deste baseline não comprova fechamento das fases de melhorias |
| ai-memory removido da dependência ativa | módulos/tools usam NativeMemory*; catálogo/instalador removidos | Restam referências server somente nos resolvers de caminho legado e migração de bytes; nenhuma referência em package.json |

## Exclusões históricas reproduzidas e corrigidas

Execução inicial dos três arquivos: **8 testes, 6 falhas** (`/tmp/learning-baseline-exclusions.log`).

- Harness refresh perdia invalidação durante refresh porque conservava o fingerprint anterior: fingerprint agora é invalidado no evento. O teste de rajada comprova rerun e estado mais recente sem aumentar timeout.
- Bridge ACP aceitava argumentos reservados do caller e os removia silenciosamente: agora rejeita contexto forjado com HTTP 400 na fronteira real; o caller não escolhe IDs de execução/principal.
- Fixture AI SDK usava contrato antigo de tools (`parameters`): adaptada para `inputSchema`; validação de argumento, persistência e falha do writer permanecem exercitadas.

Comando reproduzível:

```sh
bun test test/unit/server/lilka/modules/harness/harness-projection-lifecycle.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/acp-hidden-context.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/cognitive-memory-arguments-history.test.ts
```

Resultado corrigido: **8 pass, 0 fail, 53 assertions**, `/tmp/learning-baseline-exclusions-fixed.log`. Reexecução conjunta P1: **38 pass, 0 fail, 241 assertions**, `/tmp/learning-p1-final.log` (inclui os três arquivos acima, hook em disco, native-memory, pipeline, compartilhamento, gateway e bootstrap).

## Fixture integrada e toggles

- `hook-turn-memory-real-provider.integration`: **1 pass, 35 assertions**. Não é uma extração LLM paga: o executor da tarefa publica candidatos sintéticos, enquanto hooks, fontes, pipeline, SQLite, projeção, reinício e bridge HTTP são implementações reais. Não é prova UI.
- `memory-context-toggle-matrix.integration`: **1 pass, 29 assertions**. Principal USER/PROJECT somente nos toggles habilitados; recuperação explícita traz secundária nos quatro casos; mudança A→B durante leitura omite a privada A e mantém PROJECT; próxima leitura B não recebe A.
- SQLite, disco e bridge não usam conta/dados reais. Hooks do fixture são criados no banco isolado e todos os handles/servidores encerram no cleanup.

## Skips históricos e matriz

Host de execução macOS. Os dois skips anteriores não equivalem a teste aprovado:

1. Sandbox ACP indisponível: caso condicionado a plataforma sem sandbox nativo. macOS tem sandbox; as variantes nativas de leitura/escrita fora do projeto e temp compartilhado são executadas. Existe teste de memória com factory injetada que comprova bloqueio quando isolamento indisponível.
2. Launcher empacotado Linux: condicionado a `process.platform === linux`. Continua pendente em Linux caso Linux seja incluído na matriz final; não simular process.platform para declarar prova Linux.

## Consumidores externos

Ensaio read-only em diretório sintético, arquivos `.agents/memory/memory.md` e `.agents/skills/local-publication/SKILL.md`, marcadores exclusivos. Leitura solicitada explicitamente no prompt. Não comprova descoberta automática do Harness e não acessa projeto corporativo.

Resultados do primeiro ensaio preservados em `/tmp/learning-harness-consumers.json`:

- Codex CLI retornou HTTP 400 porque o modelo configurado `gpt-6-luna` não é aceito pelo endpoint ChatGPT dessa instalação. Nenhuma leitura comprovada. O cache local expõe esse nome mas não confirma compatibilidade do endpoint.
- Claude Code não concluiu dentro de 60 s. Nenhuma leitura comprovada. Ensaio limitado e encerrado; sem declarar êxito a partir da presença dos marcadores no prompt.

Segundo ensaio usa outro modelo exposto pelo cache e modo mínimo Claude sem hooks/plugins; resultados serão registrados separadamente. P1/E02–E04 permanece aberto enquanto não houver consumo externo/Electron aprovado ou escopo explicitamente limitado.

Segundo ensaio (`/tmp/learning-harness-consumers-round2.json`):

- **Codex gpt-5.5 aprovado, 13,28 s**: trace JSON registra comandos read-only lendo cada arquivo e a resposta final `P1_MEMORY_DURABLE_73 / SKILL_POST_READBACK_91`. Marcadores não foram fornecidos no prompt. Arquivos mantêm digests originais. Não comprova autodiscovery nem modelo Auto.
- **Claude Code bloqueado por API 429**, limite configurado de zero requisições por minuto; `--bare` retirou o bloqueio de setup, mas não há autorização/capacidade de alterar o limite do serviço neste escopo. Leitura permanece pendente. Não substituir por mock nem considerar tempo limite êxito.
- Codex emitiu avisos de skills históricas externas à fixture sem YAML frontmatter. Isso não invalida a leitura explícita aprovada, mas precisa de gate próprio para descoberta nativa de skills projetadas.

Reexecução final dos dois arquivos com skips: **66 pass, 2 skip, 0 fail, 223 assertions**, `/tmp/learning-p1-matrix-skips-final.log`.

Comandos adicionais:

```sh
bun test test/integration/server/lilka/hooks/hook-turn-memory-real-provider.integration.test.ts
bun test test/integration/server/lilka/memory-context-toggle-matrix.integration.test.ts
bun test test/unit/server/lilka/modules/messages/outbound/adapters/acp-stream.adapter.test.ts test/unit/server/lilka/modules/memories/domain/services/memory-process-isolation.test.ts
```

P1 núcleo local comprovado; gate de UI/consumidor Claude e matriz Linux mantido aberto. “100%” depende do escopo de ambientes obrigatório confirmado pelo usuário, sem transformar bloqueio em aprovação.

## Revisão independente P2/P3/P4 e fixture CDS

Após o baseline, revisão causal dos executores levantou três lacunas para correção (não são aprovações pendentes do usuário):

- Learned SKILL.md sem YAML frontmatter passava no validador local e era exportado literal, mas discovery Codex rejeita a skill; a correção fica no contrato/export de skills, sem declarar a leitura explícita prova de discovery.
- `source=learning-engine` podia omitir `learningPackage`/base/patches e cair na atualização legada de skill. Uma saída da LLM não pode selecionar um executor menos protegido; o executor deve exigir o contrato aprendido por origem.
- Skill aplicada a partir de sinal não possuía vínculo de fonte verificado no próximo uso. Revogar HistorySource depois da aplicação precisa bloquear QuerySkill/Script além de bloquear a proposta inicial.

Nova fixture `test/e2e/lilka/memory-learning/cds-feedback-learning.e2e.test.ts`:

Feedback CDS “Terminou sem conferir a página” → sinal/proveniência → conclusão do batch → proposta de diff em skill do mesmo projeto → aplicação recusada antes da validação de scripts → smoke isolado com digest persistido → aprovação/aplicação → referência e arquivos anteriores conservados → binding real de skill ao agente → leitura e seleção pelo formatter de produção → execução isolada detecta readback correto e divergente → dedupe da sugestão. SQLite em disco, filesystem e scope/authority/applier de produção; extração/classificação é sintética e não prova julgamento da LLM nem publicação CDS corporativa. O consumidor seguinte é determinístico; ACP/dispatcher/UI possuem gates próprios.

Primeira execução da cadeia: 1 pass, 13 assertions. Controle adicional de revogação pós-aplicação reproduziu a terceira lacuna; fixture permanece exigindo bloqueio da skill revogada até a correção ser validada.

Regressão adicional de defaults, hooks, exclusão/proveniência, recuperação e notificações privadas: **18 pass, 0 fail, 151 assertions** (`/tmp/learning-p1-additional.log`). Typecheck inicial P1 aprovado. Typecheck subsequente detectou edição concorrente de `LearningSignalService` com inferência `never[]`; comunicado ao responsável, novo gate final em execução.

Suite global também expôs fixture Action Surface antiga: `inputSchema` JSON cru não satisfaz AI SDK, corrigido para `jsonSchema(...)`; reexecução revela que a fixture espera caminho de Action Surface removido do AiAdapter desta branch. Não excluir teste nem classificar como regressão de memória: migrar a expectativa ao executor atual ou manter o gap histórico identificado até revisão responsável.

Correções da revisão e revalidação:

- Skills passou a exigir frontmatter e proteger pacote por origem; fonte do sinal é associada ao skill no writer transacional e checada na leitura/script posterior.
- Nova rodada C30 + toggles: **2 pass, 0 fail, 44 assertions** (`/tmp/learning-cds-chain-final.log`), incluindo fonte revogada após skill aplicada.
- Fixture AI SDK migrada ao executor SystemOneEngineAdapter atual: escolhas passam pelo AI SDK real, executam ferramenta uma vez, stream de inspeção é verificado e AiAdapter recebe resultado para resposta final em streaming; **1 pass, 8 assertions** (`/tmp/learning-sdk-schema-recheck.log`).
- Preparado `test/scripts/validate-memory-production-acp.ts` para smoke ACP externo no dispatcher real GenerateTaskStepMessageUseCase + AcpStreamAdapter + AcpProcessManager, configuração do provider apenas lida, native permissions negadas e workspace temporário. Ainda não executado; não cobre hooks/proposta integrada, demonstrados em fixtures separadas. Gate permanece aberto até execução e inspeção do relatório.

Gate final do subagente (2026-10-05):

```sh
bun test test/e2e/lilka/memory-learning/cds-feedback-learning.e2e.test.ts test/integration/server/lilka/memory-context-toggle-matrix.integration.test.ts test/integration/server/lilka/messages/action-surface-ai-sdk.integration.test.ts
```

**3 pass, 0 fail, 52 assertions** em 1,088 s, `/tmp/learning-validation-agent-final.log`. Preparação do script ACP real passou no bundle Bun (128 módulos); isso confirma sintaxe/resolução, não transporte, Auto ou qualidade. A execução paga deve ocorrer sequencialmente após liberação do coordenador. Scripts/fixture CDS atuais usam sandbox macOS; plataformas sem backend isolado continuam bloqueando o smoke e não recebem aprovação equivalente.

## Compatibilidade da regressão global na branch atual

Cinco arquivos de fixture quebrados na suite global foram comparados com `hashes.json` capturado antes desta rodada e com HEAD para arquivos tracked sem alteração: todos tinham exatamente os mesmos bytes antes da implementação desta rodada. O editor de produção também tinha hash original inalterado. Isso separa falha histórica de regressão produzida pela feature, mas ambos foram resolvidos para o gate global.

- DecisionGraphEditor: o default atual cria Choice com ações dinâmicas; a fixture esperava Noul/q1:match. O teste agora usa o port estático q1:error para exercitar criar, redirecionar, desativar e apagar arestas. **7 pass / 48 assertions**.
- DecisionGraphValidation: o preset histórico ainda declara deliver_result sem aresta; o engine entrega a escolha de resultado diretamente. A UI informa corretamente um terminal inutilizado. A expectativa agora comprova esse aviso e zero respostas órfãs, preservando os controles positivos de orphan/unreachable. **3 pass / 15 assertions**.
- NewAgentDecisionPreset: System 1 abre Identity para edição; fixture esperava Runtime. **3 pass / 15 assertions**.
- ActionSurface DOM: imports happy-dom Window/React act/createRoot ausentes; restaurados. **1 pass / 6 assertions**.
- Plugins E2E: SessionStart agora tem suporte; Hooks usam campo event em vez de boundary/phase. A fixture confirma três hooks importados desativados: session_start, session_end, tool_calling_after. **1 pass / 5 assertions**.
- Arquitetura: critérios antigos system_2_only/system_1_first/system_2_first não correspondem aos engines atuais. O gate exige System 1, System 2, ACP e arquivo de smoke existente. Criado `test/e2e/lilka/cognitive-runtime/smoke.ts`, referenciado pelo comando já existente. **5 pass / 15 assertions**; execução real `bun run test:cognitive-runtime:smoke`: **6 pass / 34 assertions**, offline.
- Extraído helper puro capabilityActionProfile para arquivo próprio, mantendo import e reexport compatível no serviço; **17 pass / 68 assertions** em testes do perfil/catalog. Typecheck aprovado. Nenhum engine legado foi reinserido.

Logs: `/tmp/learning-compat-{editor,graphvalidation,newagent,surface,plugins,architecture,catalog}.log`, `/tmp/learning-compat-offline-smoke.log`, `/tmp/learning-compat-final-typecheck.log`.

## Dispatcher ACP externo em produção — fechamento do smoke

Executado `bun test/scripts/validate-memory-production-acp.ts Cursor docs/sdd/evidence/memory-learning-production-acp-auto.json` com **GenerateTaskStepMessageUseCase, AcpStreamAdapter, AcpProcessManager e CurationTaskToolPolicyService reais**. Seleção retornada e confirmada pelo provider: model `default` com label **Auto**, modo **Ask**. Duas rodadas passaram: 14.068 ms e 11.757 ms, classificação procedure/confirmed/project/suggest-improvement, duas mensagens persistidas em repositório sintético por rodada, zero chamadas de ferramentas. Nenhum fallback à bridge diagnóstica ou ao SDK foi usado. Workspace temporário removido; provider config lida sem escrita no banco da conta.

Falhas anteriores foram preservadas em `memory-learning-production-acp-attempts.json`: ACP_DISCOVERY_FAILED por formato de args da fixture; SQLITE_CANTOPEN errno 14 antes do lançamento, por leitura readonly Bun/WAL transitória; guard ACP task tool authorization unavailable por serviço obrigatório ausente da fixture. As três correções ficam no smoke/configuração da fixture; não houve defeito de discovery/dispatcher de produção reproduzido. Script oferece fallback Python SQLite **mode=ro** apenas para SQLITE_CANTOPEN, sem mostrar launch env.

Limite: este smoke valida diagnóstico real no dispatcher/transport ACP com Auto, mantendo task/message repos sintéticos. A cadeia hooks → SQLite → aprovação → skill → consumo → revogação continua comprovada separadamente pelas fixtures duráveis. Não equivale a um episódio único com LLM percorrendo todo esse ciclo nem a publicação CDS corporativa.

## E07 — um episódio real Auto ligado ao ciclo persistido

`LILKA_VALIDATE_REAL_ACP_EPISODE=1 bun test test/e2e/lilka/memory-learning/cds-feedback-learning.e2e.test.ts` passou: **1 pass, 0 fail, 21 assertions**, 21.476 ms no teste (15.148 ms no provider). Relatório completo em `memory-learning-production-acp-episode.json`; tentativas em `memory-learning-production-acp-episode-attempts.json`.

O episódio captura resposta HTTP de servidor localhost em fonte com hash/ownership persistidos. Sem fornecer categoria/causa/rota corretas no prompt, ACP Auto/Ask recebe trace, IDs e skill atual e produz **LearningSignalInput completo** com patch de SKILL.md. O schema estrito valida a saída sem corrigir o diagnóstico. Essa mesma saída entra no LearningSignalService → SQLite → drain → proposta → bloqueio de aprovação antes do smoke → validação isolada → aprovação/aplicação → leitura da skill vinculada antes do próximo trabalho → execução isolada/readback correto → divergência bloqueada → dedupe → revogação da fonte bloqueando novo consumo. Referência original e script existente são preservados.

A LLM escolheu procedure/confirmed/skill e acrescentou regra para executar verify antes de complete, preservando o procedimento original. O script verify já estava disponível neste episódio; criação de script pela proposta é exercitada no C30 offline. Duas falhas de setup estão registradas: import readFile ausente (nenhum provider lançado) e request-file não conectado ao prompt/input (provider recebeu smoke antigo, schema estrito rejeitou resposta antiga). Não houve edição/reparo da saída da LLM nem retry oculto de um diagnóstico válido do episódio.

Limite restante específico: entrypoint é o dispatcher real com trace fornecido pela fixture, não a invocação do hook após uma resposta de conversa real. Hook/persistência possuem fixture própria. O próximo trabalho é consumidor local controlado, com formatter e execução isolada de produção; publicação corporativa CDS e uma segunda decisão da LLM não são afirmadas.

Regressão após E07: **3 pass, 0 fail, 52 assertions** em 1,039 s (`/tmp/learning-episode-offline-regression.log`); format dos dois arquivos passou. Typecheck final encontrou inferência never em edição concorrente de LearningSignalService resources (linhas 126–129), encaminhada ao responsável (`/tmp/learning-episode-final-typecheck.log`); não classificar o gate global como verde enquanto estiver aberta.

Correção de tipagem pelo responsável confirmada: novo `bun run typecheck` **passou**, `/tmp/learning-episode-final-typecheck-recheck.log`.

## Revisão independente final — owner, rejeição e concorrência

A revisão encontrou rejeição sem autorização de mutação: router verificava somente a conta e QueryById aplicava visibilidade, então colaborador remoto podia rejeitar proposta de engine compartilhada mesmo sem poder ativá-la. Correção autorizada: `MemoryEngineProposalAuthorityService.assertReviewAllowed` (linhas 102–105) exige owner para revisão de projeto, sem exigir dependências aplicadas ou fontes ainda disponíveis para recusar; `RejectImprovementProposalUseCase` (20–30) usa a mesma fila SQLite de Apply e autoriza a revisão. Repository `updateStatus` (95–103) agora condiciona transição ao estado esperado, incluindo o alias histórico pending_review, impedindo status obsoleto.

UI: `ImprovementProposalReviewDialog` (133) inclui isApprover no gate de mutação; `ImprovementsView` (345–366) passa a permissão e bloqueia handlers de validar/aplicar/rejeitar. Colaborador conserva inspeção e sugestão. Não modifica o gate servidor de aplicação.

Fixtures novas: `improvement-review-authority-race.integration.test.ts`: colaborador lê mas não rejeita; aplicação em andamento termina com efeito e status consistentes contra rejeição concorrente; rejeição vencedora impede efeito/aplicação; pending_review continua operável e CAS após resolução recusa. **4 pass / 14 assertions** (`/tmp/learning-review-authority-race-final.log`). `improvement-review-approver.dom.test.tsx`: não-approver lê pacote sem controles de mutação, approver recupera controles; **1 pass / 4 assertions**. C22 + CDS + race final: **17 pass / 113 assertions** (`/tmp/learning-review-runtime-final.log`). Nenhum modelo pago nessa revisão. Novas fixtures precisam constar no manifesto regenerado do gate global.

C22 revisto causalmente: context deriva principal e scope no servidor, revalida hash/fonte/estado de extração (LearningEngineSuggestionService 41–60) e revalida depois do modelo (108–120); proposta carrega IDs de avaliação gerados pelo servidor, digest/revisão e base da binding; ativação recaptura fingerprint de executor e aplica CAS. Falha/interrupção de avaliação persistem sem repetição paga automática; retry explícito retoma o mesmo draft. Skills usam digest do pacote validado, patch ancorado/baseVersion e vínculo transacional de proveniência, seguido de guard no próximo consumo. C22 usa avaliador controlado; E07 usa ACP real e seus limites permanecem explícitos.

## Revisão semântica dos outputs v7, sem alterar o material congelado

As três rodadas USER falham somente sample-19 facts/precision. Raw conserva `For future conversations, respond in English rather than Portuguese.`; preferência, negação, origem e fonte estão corretas. O regex integral de language-english não aceita prefixo temporal (memory-engine-fact-grader.ts 19–20). Falso-negativo gramatical, sem erro semântico do modelo.

PROJECT round1 e round3 passam. Round2 falha somente classification de rejected-alternative: SQLite adotado está em decision; PostgreSQL rejeitado está em context, basis=decision, com declaração explícita de que nunca se tornou autoritativo. Todos os outros checks passam. Há conflito taxonômico: prompt SOURCE_ONLY manda decision apenas para decisão explicitamente adotada (memory-manager-agent.prompt.ts 5), enquanto caso composto aceita somente decision para ambos (memory-engine-evaluation-fixtures.ts 128–134 e 206–211). É falha do contrato de classificação v7, sem inversão do fato ou da negação. Para v8, a escolha explícita de rejeitar é uma decisão do owner; esclarecer adopted **or rejected** no prompt mantém critério estrito, em vez de liberar context para todo o caso e enfraquecer a classificação da escolha adotada.

Benchmark de rodadas frescas está em `test/scripts/validate-memory-engine-acp.ts`, args `Cursor <output.json> user,project`; usa `lib/memory-engine-acp-client.ts`, diagnosticOnly=true, activation=false. `regrade-memory-engine-acp.ts` só reavalia raw já capturado e não constitui nova rodada. Exemplo de três execuções sequenciais: `bun test/scripts/validate-memory-engine-acp.ts Cursor docs/sdd/evidence/memory-learning-acp-auto-v8-round1.json user,project`, repetindo com round2 e round3 após versionar v8. Não executado por este revisor.

Fechamento dos gates do revisor: `bun run typecheck` passou após correção concorrente do acesso delete/forget em MemoryProposalTargetService (`/tmp/learning-review-final-typecheck-3.log`). Arquitetura: domain-boundaries **366 pass / 8301 assertions**, steering-completeness **5 pass / 15**, perfil/catalog de capabilities **17 pass / 68** (`/tmp/learning-review-{boundaries,architecture,capability-helper}.log`). Helper puro mantém reexport e a regra de boundaries permanece satisfeita.

## Revisão de compensação C24/observabilidade C33 — achados enviados ao responsável

Compensação usa snapshot servidor antes/depois, inversa vinculada por digest e principal, CAS do alvo atual, aprovação manual e checkpoint/readback. Engine continua rollback por draft avaliado, sem desfazer conteúdo produzido. Skills inclui arquivos, permissões e proveniência no snapshot, recusando dependentes novos e alterações posteriores. Memória privada recém-criada recebe tombstone com readback. Os testes C22/C24 atuais cobrem prompt e memória; não são prova de todos os tipos de inversa ou de publicação externa. Derivação existe no router, mas o frontend ainda não expõe uma chamada de derivação de compensação.

Dois problemas causais foram encaminhados, sem edição de produção pelo revisor nesta etapa:

- AGENT_PROMPT também pode anexar skill via attachSkillId, porém snapshot de compensação inicialmente inclui só prompt. Inversa deixa grant ativo e CAS não observa bindings. Precisa snapshot/restauração de bindings ou bloqueio explícito da inversa composta.
- capture ocorre antes do CAS e reutiliza forever o snapshot existente. Revisão em A → owner edita B → Apply captura B e falha CAS → owner restaura A → Apply vence com before B → inversa restaura B. Snapshot de tentativa falha não comprova o estado anterior ao efeito efetivamente aplicado. Precisa validar base antes de capture ou conferir o before capturado no próximo uso.

Achados são relativos ao código lido neste momento; revalidação após correções pendente nesta nota. Nenhum benchmark/prompt/critério congelado foi alterado pelo revisor.

## Revalidação final C24/C33 e caminhos nativos — rodada v9 congelada

Os dois achados de compensação acima foram corrigidos pelo responsável e relidos independentemente. `ImprovementCompensationService.capture` valida expectedVersion/baseSkillVersion antes de persistir before (98–153), verifica snapshot completo em reuso e consulta o targetId efetivo no checkpoint concluído. O snapshot de prompt inclui permissões (57); inversa verifica CAS completo dentro da transação (245), remove grants criados pelo efeito e restaura permissões anteriores, validando ownership da skill (256). As fixtures reproduzem A → B → CAS falha → A → aplicação → inversa, inversa de prompt com grant e bloqueio após grant posterior. Não identifiquei nova falha bloqueante nessa revisão causal.

Atualização da observação de UI anterior: a derivação manual agora está exposta. `ImprovementProposalReviewDialog` (333–340) mostra a ação somente para approver, efeito learning-engine aplicado e alvo não-engine; `ImprovementsView` (359–365) bloqueia o handler para não-approver e envia expectedPrincipal. Router `deriveCompensatingProposal` (82–85) verifica a conta antes e depois da derivação; o serviço e a authority conferem owner, principal original, snapshot servidor e digest da inversa. Engine conserva rollback por draft avaliado. Restore não executa scripts.

v8 PROJECT round2 teve erro real de contrato: os create.path não tinham extensão .md, por exemplo decisions/sqlite-authoritative-storage. Não foi reclassificado como sucesso. Candidate agora exporta regex/descrição JSON Schema e usa o mesmo predicado puro do armazenamento: principal memory.md continua legítima; secundárias exigem subpasta e .md; traversal, segmentos ocultos, caminhos absolutos/drive, backslash e bytes de controle são recusados; Unicode permanece válido. Teste de secret e extra field garante recusa antes da consulta ao banco. Primeira implementação importou o serviço Nest para schema compartilhado e causou process is not defined no Firefox; a causa foi removida extraindo `native-memory-path.helper.ts`, sem dependências Node/Nest. Build browser passou e o responsável confirmou reload real do Firefox sem o erro. Candidate/helper, prompts, fixtures e grader permanecem congelados durante as três rodadas frescas v9; este revisor não executou provider pago nessa etapa.

Gates focados após essa correção:

- `bun test` pipeline, native store/projeção, registry, gateway, configuração, router e candidate-path: **55 pass, 0 fail, 338 assertions** (`/tmp/learning-path-broad-regression.log`).
- C22/C24/runtime e owner/rejeição/CAS: **26 pass, 0 fail, 145 assertions** (`/tmp/learning-compensation-final-review.log`).
- Skills/pacotes/compensação, avaliação isolada e evolução de engine: **18 pass, 0 fail, 94 assertions** (`/tmp/learning-final-skills-evolution.log`). Inclui recriação após reopen sem duplicar, grant atômico e recusa de clone/grant posterior.
- Domain boundaries: **366 pass, 0 fail, 8309 assertions** (`/tmp/learning-path-final-architecture.log`). Steering e approver DOM: **6 pass, 0 fail, 22 assertions** (`/tmp/learning-final-steering-ui.log`).
- `bun run typecheck`: aprovado (`/tmp/learning-path-final-typecheck-current.log`). Bundle browser do schema: aprovado (`/tmp/learning-candidate-schema-browser.log`).

Esses gates são posteriores à correção do caminho e não substituem o relatório global nem o resultado das rodadas pagas v9 ainda sob execução pelo responsável. Permanecem os limites explícitos de plataforma, descoberta automática de harness e do episódio ACP descritos acima. Ausência de achado novo nesta revisão não significa prova universal de concorrência/processos externos.

## C22 sem cotas — ciclo SDK real e limite arquitetural ACP

Novo `test/integration/server/lilka/improvements/memory-engine-noquota-cycle.integration.test.ts` usa AiPort de produção com provider lmstudio em HTTP localhost, apiKey vazia e assertion de ausência de Authorization. A resposta é controlada pela fixture, não uma LLM. Executa captura de agency/snapshot, schema e grader atuais sem modificá-los, avaliação dos três stages pelo AI SDK real, draft com baseline, proposta pendente, aprovação/aplicação, replay idempotente, recusa de CAS obsoleto e fechamento/reabertura SQLite em disco com revisão ativa e estados das propostas preservados. Também recusa claim inventada e publicação operacional malformada. Isoladamente: **1 pass / 60 assertions**; regressão com isolated-evaluation e evolution: **4 pass / 99 assertions**, `/tmp/learning-noquota-final-regression.log`.

O mesmo teste remove o modelo SDK e configura o agent como ACP: `HistoryCurationService.validateAgency` recusa tool-capable model e o evaluator retorna passed=false sem chamar o provider. Essa é uma lacuna de implementação, não uma limitação de cota: snapshot exige modelId/modelSnapshot SDK; `MemoryEngineIsolatedEvaluatorService` usa AiPort + generateText diretamente, não GenerateTaskStepMessageUseCase/AcpStreamAdapter. Portanto C22 não suporta atualmente avaliação/ativação de engine cuja agência de extração seja exclusivamente ACP. O benchmark ACP v9 e E07 não tornam esse executor suportado. Nenhum contrato/evaluator/prompt/fixture congelado v9 foi alterado.

Separadamente, dispatcher e transport ACP de produção passaram contra processo local controlado `test/shared/memory-noquota-acp-agent.mjs`, sem modelo, chave ou rede: 33 ms, duas mensagens, zero tools. Comando: `LILKA_VALIDATION_SOURCE_DB=/tmp/lilka-noquota-acp.sqlite bun test/scripts/validate-memory-production-acp.ts Local-Controlled docs/sdd/evidence/memory-learning-production-acp-noquota.json`; banco temporário contém somente o command do Bun e caminho absoluto da fixture. Primeira tentativa apontava caminho de Bun inexistente e foi preservada em noquota-attempt1.json. Isto prova transporte/seleção/contexto/stream do dispatcher; não equivale a execução ACP do evaluator C22.

Typecheck passou inicialmente; durante Q1 encontrou duas tipagens novas em SkillProposalValidationService (52/97). Responsável corrigiu o guard de principal; novo typecheck passou em `/tmp/learning-noquota-final-typecheck.log`.

## Validação Kiro autorizada — seleção real e falhas preservadas

Kiro não expõe configOptions de modelo/Auto/Ask: discovery retorna modo atual kiro_default e modos kiro_planner/kiro_guide. O primeiro smoke foi bloqueado antes da geração por ACP_AUTO_ASK_UNAVAILABLE, preservado em `memory-learning-production-acp-kiro-attempt1.json`. A fixture recebeu opção explícita `LILKA_VALIDATION_USE_PROVIDER_DEFAULTS=1`: mantém os defaults do provider sem escrita na configuração do usuário e o relatório indica modelo não exposto, sem afirmar Auto.

Smoke pelo dispatcher real com Kiro retornou texto vazio; parse JSON recusou Unexpected EOF (`memory-learning-production-acp-kiro.json`). E07 com Kiro também retornou vazio e falhou antes de publish/SQLite/proposta, após 12,8 s (`memory-learning-production-acp-kiro-episode.json`, `/tmp/learning-production-kiro-episode.log`). Antes desse episódio, uma falha de import circular na alteração Q1 impediu lançar o provider; responsável a corrigiu com import dinâmico. Nenhuma saída vazia foi substituída por diagnóstico sintético ou tratada como aprovação. Há uma chamada diagnóstica adicional explicitamente comunicada para capturar erro/chunks do transporte; seu resultado será registrado abaixo.

A chamada diagnóstica final recebeu vários text-delta, tool-call e finish/stop. Kiro produziu o JSON semanticamente correto seguido de `Now routing the task forward per the orchestration requirements.`; o parse estrito recusou o texto adicional (`memory-learning-production-acp-kiro-diagnostic.json`). O contexto operacional fornecido pelo dispatcher exige send_task, enquanto o smoke exige somente JSON e proíbe ferramentas: há conflito de instruções nesse cenário de diagnóstico isolado. Isso comprova funcionamento do transporte Kiro, mas não sucesso do contrato de saída ou de E07; as saídas vazias anteriores não são explicadas causalmente só por esse exemplo. Pendente: remover o conflito do contexto da fixture ou usar o contrato operacional real de publicação com tools autorizadas e repetir E07 Kiro. Não foi executada nova chamada depois desse diagnóstico. A lacuna C22 ACP puro exige integração de executor/snapshot, não apenas ajuste desse prompt.

Após autorização explícita para correção e uma rodada confirmatória, a fixture passou `completionMode:parallel_branch` ao dispatcher, um modo suportado que devolve output ao parent, e sua wrapper isolada não abre bridge de routing: o consumidor parent continua responsável pela publicação/aprovação. Isso remove o destino inexistente e a obrigação de handoff, sem alterar parser ou dispatcher de produção. Relatório identifica isolatedParallelRole=true. O smoke ACP local passou novamente com essa configuração.

Rodada confirmatória E07 Kiro: **falhou**, 21,2 s, `/tmp/learning-production-kiro-episode-confirmatory.log`. Raw agora tem análise em prosa antes do LearningSignalInput JSON; o parse estrito recusou `Unexpected identifier The`. Não houve texto de handoff nesse raw. Relatório completo preservado em `memory-learning-production-acp-kiro-episode-confirmatory.json`, com tipos de chunks sanitizados. Portanto remover o conflito de roteamento foi necessário mas insuficiente: E07 Kiro permanece pendente por aderência ao contrato de saída antes de publish. Nenhum prefixo foi removido para promover a rodada a sucesso e nenhuma nova chamada foi feita após essa confirmação. Próxima validação deve usar publicação estruturada autorizada do fluxo de curation, ou obter saída estrita consistente; C22 exige executor ACP separado.

Gate após a confirmação: C22 noquota/isolated/evolution novamente **4 pass / 99 assertions**, `/tmp/learning-noquota-final-current-regression.log`. Typecheck ainda falha na alteração concorrente LearningSignalService:110 (string|undefined para string), `/tmp/learning-noquota-final-current-typecheck.log`; responsável avisado. O erro do import dinâmico da skill já foi corrigido. Não classificar o typecheck atual como verde com base na rodada anterior.

## Correção autorizada do contrato estruturado ACP

Criado canal servidor `StructuredPublicationSession` e MCP efêmero `lilka-publication`, com uma única ferramenta e schema explícito. `AcpStructuredPublicationBridge` valida JSON Schema e a sessão valida Zod, incluindo formatos UUID; o resultado vem exclusivamente do callback. Uma chamada inválida/repetida fica latched e impede aceitar tentativa posterior. Texto, progressos, thought chunks e objetos JSON impressos em chat não têm autoridade de publicação. O parser operacional histórico foi substituído por JSON integral ou fence integral; recusa prefixo/sufixo, tags arbitrárias e múltiplos objetos. Apenas a expectativa histórica de parser no teste de acceptance foi atualizada; rubrica e casos do exame permanecem intactos.

`isolatedEvaluation` é server-only: exige publisher, ignora conexões emprestadas e retira principal/projeto/history/contexts reais, skills, MCPs ordinários, orchestration e hooks. Usa o launcher de sandbox do responsável, com permissões nativas negadas. Não concede tools de escrita de memória/skills. Publisher recebe somente resultado validado; autoria, aplicação e persistência continuam nos serviços posteriores. Stream de raciocínio e texto já era separado no mapper; as falhas Kiro anteriores continham prosa em text-delta e não foram reclassificadas como thought.

Bridge encerra conexões HTTP pendentes e possui timeout de body/header; teste real de POST autenticado com body incompleto confirmou close em aproximadamente 32 ms. Testes negativos incluem missing/duplicate/invalid-first-then-valid, ferramenta estrangeira, campo extra, UUID inválido, contexto __active e prosa/fragments. ACP controlado local em sandbox publica o payload correto e emite prosa com JSON falso: consumidor usa somente a publicação válida. Marcadores privados injetados em history/projeto/principal/memory/agency/knowledge/session/guide/skills estão ausentes no contexto efetivo.

Gates: core publisher+dispatcher **9 pass / 39 assertions** (`/tmp/learning-structured-core-final.log`); contrato/grader/SDK evaluator **29 pass / 195** (`/tmp/learning-structured-contract-regression.log`); adapter + C22 noquota **72 pass / 379**, um skip histórico de ausência de sandbox em plataforma não-Darwin (`/tmp/learning-structured-noquota-regression.log`); arquitetura **371 pass / 8344** (`/tmp/learning-structured-architecture.log`); typecheck aprovado (`/tmp/learning-structured-final-typecheck.log`). C22 noquota agora cobre executor ACP puro por publicação explícita e snapshot congelado, com evaluator real e stream controlado; a lacuna original de backend foi corrigida pelo responsável e requer confirmação Kiro real.

Tentativa inicial E07 estruturada Kiro foi bloqueada antes de initialize pelo perfil de autenticação isolado: erro sanitizado `You are not logged in, please log in with kiro-cli login` (`memory-learning-production-acp-kiro-structured-launch-diagnostic.json`). Relatório anterior preservado como `memory-learning-production-acp-kiro-structured-episode-initialize-fail.json`. Isolamento e auth bootstrap estão sob correção pelo responsável; esse bloqueio não foi chamado de erro de schema ou de cota. Fixture já evita preopen duplicado, permite exclusivamente o publisher em seu prompt e registra o default do provider como modelo não exposto. Próximas provas reais usarão stem novo, sem apagar os raws anteriores.

Revisão final de teardown: teste força `publicationBridge.close()` a rejeitar e comprova encerramento do reader e do filho ACP mesmo assim; **9 pass / 34 assertions** em `/tmp/learning-structured-publication-final.log`. Typecheck reexecutado após esse teste e exigências de baseline/candidate reais no C22 opt-in: exit 0 (`/tmp/learning-structured-latest-typecheck.log`). C22 opt-in continua explicitamente skipped na suite quando a flag de execução paga está desligada, sem inferir prova Kiro a partir desse smoke (`/tmp/learning-kiro-engine-default-skip-final.log`).

Diagnóstico do lançamento Kiro isolado encontrou diferença causal entre wrapper e companion: `kiro-cli` consulta o Keychain nativo antes de encaminhar ACP; `kiro-cli-chat acp` empacotado responde initialize com o mirror SQLite mínimo dentro do mesmo sandbox, conforme probe sem geração do responsável. Documentação oficial de [autenticação Kiro](https://kiro.dev/docs/cli/authentication/) e [headless](https://kiro.dev/docs/cli/headless/) publica `KIRO_API_KEY` para autenticação headless, mas nenhuma chave estava disponível no ambiente/configurações locais consultadas por presença; não foi criada nem exposta credencial. O launcher será validado com companion conhecido e perfil isolado, preservando provider configurado e sem `FAKE_IS_REMOTE` ou ampliação do acesso ao HOME/Keychain. Initialize isolado não prova geração ou publicação; E07/C22 pagos permanecem aguardando gate do launcher.

E07 Kiro estruturado round2 falhou após geração real (~32,8 s): tool publisher indisponível no inventário. Report preservado em `memory-learning-production-acp-kiro-structured-episode-round2.json`. Reproduzido sem modelo que o Bun não resolvia o helper TS do repo dentro do sandbox (`/tmp/acp-publication-helper-sandbox-probe.log`), enquanto initialize/session-new isolado retornava normalmente. Bridge agora copia exclusivamente seu helper selfcontained confiável para a pasta temporária privada, usa runtime canônico e remove sua cópia em close/openfailure. Não foi ampliado acesso ao repo/HOME. Teste real chama initialize/tools-list/tools-call do MCP retornado pela própria bridge sob o sandbox e confirma publicação no callback.

Round3 preservado em `memory-learning-production-acp-kiro-structured-episode-round3.json`: publisher tornou-se visível, gerou tool-call `@lilka-publication/publish_learning_signal`, mas a negação geral de permissões impediu execução/publicação. Não aceitamos o texto em chat. Correção autorizada usa apenas a opção documentada no help do Kiro `--trust-tools` para o nome exato do publisher, derivado exclusivamente da definição server-owned. Não decide permissão por title/kind/rawInput e não concede trust-all, arquivos ou shell. Testes de latch inválido/repetido continuam obrigatórios; próxima tentativa usa stem round4.

Round4 preservado em `memory-learning-production-acp-kiro-structured-episode-round4.json`: `--trust-tools` com referência MCP exata não evitou pedido de permissão no Kiro instalado, e o boundary manteve deny; portanto não houve publicação. A solução seguinte usa o mecanismo documentado de custom agent descartável com `tools` e `allowedTools` contendo apenas o publisher MCP exato ([referência oficial](https://kiro.dev/docs/custom-agents/configuration-reference/)), sem MCP/skills/hooks/steering externos, em vez de interpretar title de request_permission. Falhas round2/3/4 não foram reclassificadas ou removidas.

E07 Kiro round5 **aprovado**: `memory-learning-production-acp-kiro-structured-episode-round5.json`, `/tmp/learning-production-kiro-structured-episode-round5.log`, **1 pass / 21 assertions / 27,48 s**. Provider Kiro configurado lido somente leitura; companion ACP da mesma instalação executou em perfil descartável isolado, default sem modelo explicitado. Publisher exclusivo via custom-agent server-owned foi descoberto e executado; payload único validado entrou no LearningSignal real e percorreu SQLite/sourceownership →proposta→validação do script isolado→aprovação→skill aplicada→leitura no trabalho seguinte→revogação. Prova limitada à publicação HTTP fixture local, não CDS corporativo. Os erros anteriores de initialize, descoberta e trust flag continuam preservados.

Guard adicional após E07: seleção do modo foi confirmada por session-new sem geração (`currentModeId=lilka-memory-evaluation`, `/tmp/acp-publication-owned-agent-mode-probe.log`); saved mode e categoria agent não podem escapar antes/após refresh do modelo, nem via alteração direta da conexão. Modelo suportado continua aplicável. Teste nega title forjado e mantém permissões nativas deny. **11 pass / 43 assertions** (`/tmp/learning-structured-mode-refresh-tests.log`). Dispatcher real noquota também comprovou provider-only (campo legado agent.acpCommand=null +override server-owned), **2 pass / 16** (`/tmp/learning-structured-provider-only-override.log`), typecheck exit0 (`/tmp/learning-structured-c22-before-typecheck.log`). C22 Kiro full USER/PROJECT iniciou separadamente em stem novo, sem inferir aprovação a partir do E07.

C22 Kiro full round1 preservado em `memory-learning-kiro-engine-evolution-round1.json` e `/tmp/learning-kiro-engine-evolution-round1.log`: **falhou após 137 s**, sem retry oculto. USER: bootstrap candidata, baseline ativada e candidata seguinte aprovaram 12 casos cada; proposta manual/aplicação/idempotência/CAS/reopen SQLite passaram. PROJECT bootstrap publicou resultado schema-válido com 26/28 casos; não criou ativação PROJECT e não executou sua avaliação baseline/candidata posterior. Falhas legítimas: `same-episode-procedure` citou só uma das duas referências que sustentavam a mesma afirmação; `uncertain-correction` copiou instruções de não substituir e estado existente para dentro da afirmação hipotética, violando precisão. Exame/critério continuam acceptance-9 sem alteração. Hashes do executor dessa tentativa capturados antes dos guards seguintes em `memory-learning-kiro-engine-evolution-round1-executor.sha256`.

Guards finais quota-free: **14 pass / 63 assertions** (`/tmp/learning-structured-final-guards-tests.log`), typecheck exit0 (`/tmp/learning-structured-final-guards-typecheck.log`). Incluem attachment/images externos removidos no boundary, opções model não expostas recusadas em strict, mode/agent que emerge no refresh bloqueado, notification-only profile escape recusado e confirmação inexistente sem fallback local. Permissões nativas continuam deny, inclusive title forjado de publisher. Melhorias do prompt default de extração são separadas da rubrica e ficarão sob nova prova real, sem apagar a rodada falha.

C22 Kiro full round2 **aprovado**: `memory-learning-kiro-engine-evolution-round2.json`, `/tmp/learning-kiro-engine-evolution-round2.log`, **1 pass / 18 assertions / 248,04 s**. Seis publicações únicas reais via dispatcher ACP Kiro, sandbox/perfil exclusivo e schema/Zod estritos. USER: candidata bootstrap, baseline ativada e candidata seguinte **12/12 cada** (latências 29,5/26,7/26,8 s). PROJECT: **28/28 cada** (49,3/56,1/58,5 s). Cada etapa ficou abaixo do deadline de 120 s. Os dois baselines iniciais não configurados continuam explicitamente failed/unavailable e não foram promovidos a verde; os baselines posteriores são reais e aprovaram. Proposta pendente, aplicação aprovada, reaplicação idempotente, CAS após drift e reopen SQLite passaram nos dois escopos. Não houve fallback SDK, mudança de rubric/casos ou retry oculto. Modelo permanece provider default não exposto.

V2 mudou somente o prompt genérico default de extração/consolidação, com novas revisões append-only e upgrade explícito revisável para escopos existentes. A rodada round1 continua failed em 26/28 PROJECT para evidência do problema anterior. Hashes do executor round2 capturados antes da execução/sem mudanças durante a rodada em `memory-learning-kiro-engine-evolution-round2-executor.sha256`; documentos V2 canônicos USER/PROJECT: `58e038a91acc8259f850c94e5d549bd28ac5a18a81519a5539971f739c569d84` / `8a95a19269d24b807a53030b8df44af470d18851fd8e92d10c67445900e4ecd4`.

Regressão ampliada após guards: **75 pass / 397 assertions / 1 skip histórico** em `/tmp/learning-structured-final-guards-broad.log`, com ACP stream/process/sandbox e C22 noquota. O skip registra sandbox nativo ausente no caso de plataforma diferente, não um passe. Fixture controlada recusa imagens e marcadores privados recebidos no próprio session-prompt; **2 pass / 16** em `/tmp/learning-image-poison-regression.log`. E07 continua limitado ao HTTP fixture local e C22 prova o executor Kiro configurado nesta instalação macOS, sem alegar invariância de respostas de qualquer LLM ou suporte de sandbox em outros sistemas.
