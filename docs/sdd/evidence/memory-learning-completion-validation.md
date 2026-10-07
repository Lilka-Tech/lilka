# Memória e autoaperfeiçoamento — implementação e validação

Data: 2026-10-05. Branch/workspace atual: `feature/action-surface`, HEAD inicial `7b743c3f43d738ecce408a7ef51314c720efdeff`. Sem commit, publicação ou CI. O workspace já tinha 304 entradas de alterações; elas foram preservadas. Este relatório distingue implementação, evidência local e gates ainda abertos.

## Resultado e fronteiras

A engine mantém SQLite como autoridade, projeções Markdown para Harness, USER privado e PROJECT compartilhado. A principal continua sob toggles; hooks recuperam a secundária e extraem após conclusão. Diagnósticos são registrados com fontes e proprietário; a LLM sugere destinos, mas o servidor autoriza cada efeito.

Aprendizado produz memória, skill do domínio daquele projeto, prompt, agência ou evolução da engine. Skills aplicáveis são selecionadas e lidas antes do trabalho. Pacotes têm diff, revisão-base, manifesto e scripts vinculados; aplicação não executa scripts. O smoke real ocorre em sandbox macOS, sem rede, e valida stdout e arquivos. Fontes revogadas bloqueiam uso e exportação posterior.

A evolução da engine usa draft → avaliação baseline/candidata fora da transação SQLite → proposta → política de aprovação existente → ativação CAS. Jobs com resultado incerto não provocam novas chamadas pagas automáticas; retry é explícito e reusa o draft. Um grupo de propostas não é uma transação global.

Q1–Q3 foram respondidas pelo usuário em 2026-10-05: scripts seguem a política existente após validação isolada real; conversas de projeto são compartilhadas e podem fundamentar melhorias PROJECT; a matriz obrigatória é macOS/Electron, com ACP Kiro. USER permanece privado por conta. Os resultados históricos abaixo são preservados; a revalidação posterior fica no relatório de continuidade.

## Evidência por camada

| Camada | Resultado verificado | Relatório / limite |
|---|---|---|
| Persistência/hooks/projeção | SQLite em disco, fechamento/reabertura, conclusão real de hook, principal e secundária, quatro combinações de toggle, importação/CAS/conflito, isolamento de conta/projeto | [Baseline](memory-learning-baseline-validation.md); testes integrados não substituem toda a matriz Electron |
| Diagnóstico/autoridade/aplicação | Contrato fechado, fontes/hash, dedupe, dependências, reautorização após await, prompt/grafo CAS, evolução USER/PROJECT e replay | [Runtime](memory-learning-runtime-validation.md); testes de evolução usam evaluator controlado, resultados LLM separados |
| Skills | Seleção antes de SDK/ACP, prioridade/exclusão, pacotes/patches, processo real isolado, revogação/readback/exportação; materialização de instalação existente a partir do SQLite | [Skills](memory-learning-skills-validation.md); scripts `.sh`/`.py` locais, sem dependências ou rede; plataformas sem sandbox permanecem pendentes |
| Interface Firefox | Fila/estado/erro de recuperação; diagnóstico privado dispensado, reload e API confirmam no-op ([readback](memory-learning-ui-queue-readback.json), [captura](memory-learning-ui-queue.png)); diff real de três arquivos, validação pelo endpoint real, aplicação e reload exibindo Applied; API confirma proposta e skill persistidas | [Readback](memory-learning-ui-readback.json), [captura](memory-learning-ui-skill-applied.png). Fixture UI usa SQLite em memória; restart em disco é prova separada |
| Electron macOS | App real iniciou; USER memory editada, salva e relida após reload, path exibido | [Captura](memory-learning-electron-memory.png). Não afirma reinício do processo nem troca de conta/PROJECT pela UI Electron |
| ACP de produção | Dispatcher `GenerateTaskStepMessageUseCase`/AcpStreamAdapter real, Auto/Ask, tools indisponíveis e escopo capturado | [Smoke](memory-learning-production-acp-auto.json), [tentativas](memory-learning-production-acp-attempts.json) |
| Episódio ACP de produção | Saída real de LearningSignalInput percorre SQLite → proposta → validação → aprovação/aplicação → consumo → dedupe → revogação: 1 pass, 21 assertions | [Episódio](memory-learning-production-acp-episode.json), [tentativas](memory-learning-production-acp-episode-attempts.json). Publicação HTTP local; próximo consumidor é controlado, não segunda LLM |
| Consumidor Harness | Codex CLI leu arquivos e retornou os tokens esperados | Baseline contém comando/trace. Claude `--bare` respondeu 429, quota 0/min; smoke Claude histórico ficou bloqueado, mas não integra a matriz obrigatória escolhida em Q3 |

## Benchmark congelado e falhas preservadas

A avaliação mede uma gramática de fatos limitada aos casos, não compreensão semântica universal. O documento da candidata não altera o próprio exame. Fontes, negação, incerteza, revisão/CAS, escopo, precisão e igualdade entre corpo e claims são verificados separadamente; não basta copiar palavras-chave.

- v4/v5: relatórios originais permanecem. v5 expôs limite obsoleto de 20 linhas do parser, corrigido para o tamanho do banco congelado com cardinalidade exata.
- v6: três rodadas novas Auto. USER passou 3/3; PROJECT passou 1/3. Falhas incluem precisão/narrativa, classificação ambígua de uma afirmação factual e uma divergência real entre corpo e claims. Não foram reclassificadas como novas aprovações.
- v7: preserva v6, corrige classificação factual sem adoção explícita e reconhece somente composições inteiramente conhecidas. Curador v11 separa fatos de notas de processamento/proveniência. Dois novos casos foram reservados antes das chamadas; [freeze](memory-learning-fixture-v7-freeze.json) inclui digests de critérios, prompts e evaluator. v7: USER 0/3 por falsa negativa do enquadramento temporal exato; PROJECT 2/3, com uma divergência de classificação prompt/rubrica para opção rejeitada. Revisão semântica independente preservou conteúdo/negação corretos e os FAIL originais.
- v8: normalização temporal restrita a preferências duráveis EN/PT, controles negativos de temporário/negação/orações extras; prompt v10 alinha escolhas adotadas ou rejeitadas como decisão. Novos negativos de privacidade e progresso foram reservados antes das chamadas. [Freeze v8](memory-learning-fixture-v8-freeze.json). Três rodadas v8 concluídas: USER 3/3, PROJECT 2/3. A falha PROJECT gerou 11 paths sem extensão `.md`, rejeitados pelo contrato real; uma claim também copiou instrução de curadoria. Esse FAIL não foi convertido em sucesso. v9: schema de caminho descreve e aplica o mesmo contrato do NativeStore, exportável para JSON e browser, preservando `memory.md` principal. Um helper puro impede import de Nest no cliente. Prompt v11 exige creates secundárias em category/name.md. [Freeze v9](memory-learning-fixture-v9-freeze.json) inclui schema/helper e dois novos reservados. As três rodadas v9 passaram: USER 12/12 e PROJECT 28/28 em cada rodada, mais 3 controles de recuperação por escopo/rodada. Digests congelados permaneceram intactos. [Resumo final](memory-learning-acp-auto-final-summary.json), [round 1](memory-learning-acp-auto-v9-round1.json), [round 2](memory-learning-acp-auto-v9-round2.json), [round 3](memory-learning-acp-auto-v9-round3.json). Latência por escopo: USER 41,6–48,8 s; PROJECT 59,3–69,4 s. Tokens/custo não foram reportados pelo ACP.

Os prompts configurados e não vazios não são sobrescritos pelo seed v11: configurações existentes seguem seu fluxo de revisão. Dados do benchmark e episódio são sintéticos; configuração do provider foi lida sem copiar credenciais para relatórios.

## Regressão e revisão

A primeira suite global executou 1.269 batches: 1.255 passaram, 14 falharam. [Resumo original](memory-learning-global-regression-initial.json) preservado. As causas foram isoladas: fixtures adjacentes desatualizadas de Action Surface/transação, i18n, invalidation parcial do Harness, autorização e reassessment. Não houve exclusão de testes para obter verde; gates focados passaram após correções. A suite global final concluiu os 1.271 batches com 1.271 pass, 0 fail, 0 skip ([resumo](memory-learning-global-regression-final.json)); o wrapper terminou com exit 1 no gate nativo: `Native mutation baseline requires Linux; use the Linux CI environment`. Os mutation tests executados no macOS não substituem esse baseline; [contagem macOS](memory-learning-native-mutation-macos.json) preservada. O manifesto final contém 1.373 arquivos/1.274 batches: três novos arquivos entraram depois da suite global. Eles e os módulos modificados foram revalidados por gates focados; não se apresenta a rodada de 1.271 como execução do manifesto posterior. Pipeline/native/projeção/candidate: 55 testes/338 assertions; C24/C22/review: 26/145; runtime final com recovery de pacote: 42/227; skills/evolution: 18/94; boundary: 366/8.309. Revisão final independente não encontrou achado concreto novo.

Revisão independente encontrou rejeição sem guard equivalente ao apply, e ausência de observabilidade da fila de evolução/rollback por alvo. Rejeição agora exige autorização de review e compartilha a fila SQLite com apply; status muda com CAS pending→applied/rejected. UI oculta mutações para não aprovadores. Gates de owner/race/legacy passaram (4 testes, 14 assertions) e DOM (1 teste, 7 assertions incluindo propor restauração). A revisão também encontrou snapshot de compensação capturado antes de CAS e permissão de skill associada ao prompt. Os testes A→B→CAS falho→A, prompt+grant, grant posterior, grafo e memória USER criada passaram após a correção. Compensações são propostas server-owned com CAS e aprovação manual, uma por efeito; engine segue rollback avaliado separado. Receipts atômicos de criação de skill recuperam o mesmo ID após commit interrompido, recusando payload divergente, edição posterior ou novo uso (16 testes/61 assertions). Sem snapshot histórico completo, derive recusa e não infere inversa.

## Comandos reproduzíveis

```sh
bun run generate:ci
bun run typecheck
bunx vite build --config src/client/lilka/vite.config.ts
bun run check:runtime-policy
bun run test:cognitive-runtime:smoke
LILKA_REGENERATE_MANIFEST=true bun run test
bun run test/scripts/validate-memory-engine-acp.ts Cursor temp/memory-engine-acp-validation-new.json
bun run test/scripts/start-memory-learning-ui-fixture.ts
```

Rodadas pagas são serializadas; budgets permanecem limitados. Comandos adicionais e resultados individuais ficam nos três relatórios de responsabilidade. Logs locais `/tmp/lilka-learning-*` não substituem os JSON/capturas duráveis neste diretório.

## Pendências da execução inicial — histórico

1. Q1–Q3 resolvidas: conferir implementação e revalidação no relatório de continuidade; nenhuma conversa de projeto é tratada como privada.
2. Claude consumidor: quota externa 429 histórica; removido da matriz obrigatória por Q3, sem declarar esse teste aprovado.
3. Electron: USER save/reload provado; PROJECT/troca de conta/reinício do processo e descoberta automática pelos consumidores não estão comprovados na mesma jornada UI. Obrigatoriedade depende de Q3.
4. Gate nativo de mutation testing Linux: no macOS exige plataforma Linux; Docker CLI existe, daemon ausente. 1.271 batches locais passaram; últimos arquivos adicionados são verificados com gates focados e manifesto regenerado.
5. Evolução da engine: orquestração validada com evaluator controlado e evaluator real com ponte ACP diagnóstica; o episódio de produção valida diagnóstico pelo dispatcher real. Não afirmar que uma evolução C22 completa com ACP de produção foi executada.
6. Não alegar cobertura de Windows/Linux, rollback atômico de grupo, publicação corporativa ou consumidor LLM posterior que não foram executados.


## Estado final da execução local

As entregas técnicas de P0–P6 foram implementadas e revalidadas nos caminhos suportados, com revisão independente e correções de recuperação/autoridade. As decisões Q1–Q3 foram posteriormente resolvidas; os gates de validação descritos no relatório de continuidade ainda devem ser considerados; isso não equivale a todas as fases encerradas. Geração tRPC, typecheck, build cliente, runtime policy e diff-check passaram. Lint dos quatro arquivos de UI/fixture alterados passou sem erros, com quatro warnings de índices de React; isso não é afirmação de lint global do workspace. Seeds preservam prompts personalizados; v11 aplica a novos defaults ou revisão explícita.

O benchmark v9 aprovado é um ensaio sintético de contrato/fatos com gramática limitada; os reservados finais são controles de exclusão. O corpus contém variantes positivas observadas nas rodadas anteriores. Esta evidência não garante qualquer saída futura nem substitui acompanhamento de qualidade em uso real.

Nenhuma migração de dados reais, chamada a serviço corporativo, alteração de conta real, commit ou publicação foi realizada. As fixtures usaram diretórios/bancos isolados. Os marcos A/B permanecem abertos pelas pendências descritas; a implementação não é apresentada como 100% de todos os ambientes.

## Continuidade após respostas do usuário

Q1–Q3 resolvidas e revalidadas; consultar [revalidação e pendências atuais](memory-learning-followup-validation.md). Este complemento substitui as pendências de decisão e matriz, preservando resultados históricos e FAIL anteriores.

## Fechamento posterior das lacunas ACP

E07 Kiro real aprovado na rodada estruturada 5; C22 Kiro puro aprovado na rodada 2 com engine default v2: USER 12/12 e PROJECT 28/28 em candidata inicial, baseline ativa e candidata seguinte. Inclui propostas/aprovação/aplicação, idempotência, CAS e reabertura SQLite, sem fallback SDK. Isso substitui a pendência 5 da execução inicial, preservada acima. [Evidência e limites atuais](memory-learning-followup-validation.md).

A revisão v2 é imutável e aparece no catálogo; bindings existentes e customizações permanecem ativos até upgrade explícito por draft/avaliação/aprovação. E04 macOS/Electron também foi posteriormente revalidado para USER A/B, PROJECT compartilhado, reinício e projeções em disco. As fixtures usam identidades controladas; esse teste não é login cloud real. Gate Linux, CI/publicação e nova suite global completa não foram executados nesta correção. Não estender o fechamento das duas lacunas à cobertura universal de ambientes ou qualidade de qualquer saída futura.
