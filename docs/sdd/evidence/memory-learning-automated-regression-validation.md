# Automação e regressão da memória — 2026-10-05

Execução autorizada na branch `feature/action-surface`, no checkout compartilhado atual, sem commit ou publicação. Testes determinísticos usam SQLite real e transportes locais controlados; a validação visual Firefox headless ocorre separadamente. As avaliações Kiro reais do turno anterior são evidência histórica, não uma nova chamada paga nesta execução.

## Cobertura acrescentada

- Upgrade v2 USER e PROJECT conserva binding ativo, revisão antiga, engine desabilitada, limites configurados e hook customizado desabilitado. Agência e modelo SDK escolhidos pelo usuário são conservados no draft; template v2 imutável permanece intacto.
- Replay da mesma solicitação cria um draft; alteração de request key e template de outro escopo são recusados. Documento explicitamente fornecido pelo proprietário prevalece sobre a seleção padrão. Mudança da conta USER bloqueia a criação e não deixa novo draft persistido.
- O teste antigo de materialização MCP importava `vitest`, ausente do projeto. Foi atualizado para o executor convencional `bun:test`, preservando seus casos e expectativas.
- O grader ganhou uma verificação automática dos oito hashes originais v9: corpus, rubrica, schema, prompt e helper não podem mudar silenciosamente. O executor autorizado é excluído desta imutabilidade. Nenhuma expectativa do exame foi relaxada.
- DOM da engine acompanha a nova apresentação: painel técnico fechado inicialmente, feedback visível, edição suja conservada ao fechar/reabrir e troca de conta reiniciando a expansão sem mostrar editor/callback privado antigo. Labels e regras de avaliação/ativação continuam verificadas.
- Formatação Biome foi corrigida em onze testes backend relacionados a memória/improvements/skills, com lista explícita e sem reescrever arquivos congelados ou evidências históricas.

## Gates atuais

| Comando | Resultado |
|---|---|
| `bun test test/integration/server/lilka/improvements/memory-engine-default-upgrade.integration.test.ts` | 3 pass / 44 assertions |
| `bun test test/unit/server/lilka/modules/messages/domain/action-surface/mcp-expansion-materialize.test.ts` | 2 pass / 4 assertions |
| `LILKA_REGENERATE_MANIFEST=true LILKA_TEST_RUN_MUTATION=false bun run test` | 1279/1279 batches aprovados, 1378 arquivos; JUnit 7066 testes / 85813 assertions / zero failures / 85 skips condicionais. Native Cargo 17/17; sem exclusão PostgreSQL/media |
| Segunda execução do mesmo comando, após arquitetura/UI | 1279/1279 batches aprovados; 7068 testes / 86216 assertions / zero failures / 85 skips condicionais; Cargo 17/17 |
| `bun test test/unit/server/lilka/improvements/memory-engine-acceptance-grader.test.ts` | 21 pass / 147 assertions, incluindo o novo freeze guard e igualdade byte a byte do prompt compartilhado com o seed histórico |
| Regressão ampliada memória/improvements/ACP adapters (55 arquivos), final após ports | 398 pass / 1624 assertions / zero failures / um skip condicional para plataforma sem sandbox |
| Regressão arquitetura/seed/hooks/skills/memória/action-surface (141 arquivos) | 653 pass / 2328 assertions / zero failures / um skip para launcher empacotado ausente |
| `bun test test/unit/client/lilka/memories/MemoryEnginePanel.dom.test.tsx` | 1 pass / 26 assertions após a reorganização visual |
| `bun test test/unit/client/lilka/memories/NativeMemoryPanel.dom.test.tsx` | 2 pass / 14 assertions |
| `bun test test/unit/client/lilka/memories/improvement-review-approver.dom.test.tsx` | 1 pass / 7 assertions após o novo ReviewDialog |
| `bun test test/unit/client/lilka/memories/MemoryTree.test.tsx` | 3 pass / 10 assertions |
| `bun run typecheck` | Aprovado novamente após estabilização de arquitetura/UI |
| `bun run check:runtime-policy` | Aprovado |
| `bun run src/infrastructure/tooling/check-repo-health.ts` | React 100 / NestJS 94 / Fallow 67,1: score atende baseline; gate global continua recusando 355 diagnósticos novos perante o ratchet antigo, conforme evidência de arquitetura |
| `bun run lint` | Final exit 0: 4474 arquivos, zero erros, 671 warnings / 105 infos; originais congelados e outputs de evidência preservados pela política de formatação |
| `bunx knip --config src/infrastructure/repo/knip.json` | Primeira passagem falhou; após correções de ownership/entrypoints, execução final exit 0 |
| `bunx depcruise src --config src/infrastructure/repo/dependency-cruiser.cjs` | Primeira passagem 26 violações; execução final zero violações (2802 módulos / 11518 dependências) |
| `git diff --check` | Aprovado |
| Biome dos testes e relatório desta responsabilidade | Zero erros; dois avisos informativos useTemplate antigos no grader |

O resumo `reports/test/summary.json` existente no início é histórico (1271 batches) e não foi usado para declarar esta execução aprovada. O runner recriou os relatórios de casos/cobertura e o resumo final foi relido ao término. Não alterar rubrica, corpus ou arquivos congelados apenas para obter aprovação de lint. Mutation nativo Linux é gate separado da matriz macOS escolhida; a variável acima desativa apenas a etapa mutation, não testes nativos normais.

O resumo atual foi relido do disco e os contadores de casos foram somados exclusivamente dos atributos de raiz dos 1279 XMLs JUnit, evitando contar suites filhas duas vezes. Os 85 skips são de casos condicionais/opt-in; zero batches foram pulados. [Resumo e digests atuais](memory-learning-automated-full-suite-2026-10-05.json). Não somar os testes focados ao total global como se fossem casos únicos.

A execução global ocorreu em paralelo às mudanças de arquitetura/UI: é prova de sua janela de execução. O arquivo de upgrade já contém os três testes nesta suite; o freeze guard foi validado posteriormente em teste focado. Regressão final dos módulos alterados ainda precisa ser registrada após estabilização de todos os responsáveis.

Depois da extração dos helpers de domínio, leaf contracts e remoção dos ciclos, uma segunda suite global completa aprovou o manifesto atual. Não substitui o relatório da primeira execução: [resultado final, digests e lista dos skips](memory-learning-automated-full-suite-final-2026-10-05.json). Correções posteriores de formatação/import-sort são acompanhadas por testes focados, não apresentadas como uma terceira suite completa.

## Formatação adicional solicitada

Biome corrigiu explicitamente os testes/scripts restantes sem tocar nos arquivos congelados: 21 caminhos. Reteste de 17 arquivos Bun em processos independentes: 117 pass / 368 assertions. O script Electron passou em `node --check`. O hook desabilitado da fixture de upgrade usa o evento canônico `agent_message_after`; upgrade continua 3 pass / 44 assertions.

A primeira tentativa pós-formatação escolheu Bun para dois specs importando `@playwright/test`; ambos recusaram o executor antes de qualquer caso executado. [Tentativa preservada](memory-learning-automated-postformat-tests-wrong-runner-2026-10-05.json). O erro não era do produto. O runner foi corrigido para Playwright, Firefox headless, fixture própria na porta 5177 e `LILKA_HOOK_REAL_PROVIDER=0`; os 16 casos estão em execução. Os outros arquivos aprovados e comandos constam no [relatório pós-formatação](memory-learning-automated-postformat-tests-2026-10-05.json).

### Hooks legados portados e aprovados

**15 pass / um skip opt-in LM Studio / zero failures / zero flaky, Firefox headless, 71,36 s.** [Resultado](memory-learning-hooks-current-contracts-2026-10-05.json). Runner reproduzível: `bunx playwright test --config test/e2e/lilka/hooks/playwright.ui.config.ts`. Usa apenas a fixture descartável própria, não reaproveita servidor já aberto e mantém o provider real desligado. O skip LM Studio permanece explícito, fora da matriz ACP Kiro.

| Contrato antigo | Contrato atual exercitado |
|---|---|
| Boundary × phase, summaries e botões intermediários | Eventos nomeados pelo seletor; editor aberto, roundtrip User/Project/Agent e readback no endpoint real |
| Criar comando shell arbitrário | Criar Skill registrada com script controlado, escolher no editor, salvar/reabrir, enviar chat real pelo executor controlado, reler trace completed e redigido após reload |
| Simulação e histórico como controles antigos da tela | Preview efetivo no serviço real, ausência de persistência do editor não salvo; trace persistido pelo serviço de inspeção |
| Engine System 1 e maxSteps fixo legados | Picker de modelo por tipo de execução, única executionSequence explícita persistida e conservada ao recarregar; controle removido ausente |
| Condição JSON editável removida | Validação de variável de prompt não suportada no campo proprietário; falha não publica Hook |
| Criar segundo comando para provar lifecycle | CAS sobre Hook salvo e recusa de replay obsoleto; lifecycle e trace já verificados pelo script registrado |

Composição, override desabilitado, escopos herdados, principal USER, parâmetros/limites de scripts, preview de prompt/evento, aviso de resultado descartado e ausência de Behaviors continuam cobertos. A primeira portagem aprovou 12 casos, com três falhas de locator ambíguo (option e painel compartilham data-hook-event); os locators foram restringidos ao painel real e a confirmatória acima passou. Log preservado: `/tmp/lilka-memory-automated-hooks-current-contracts-attempt1.log`.

DOM é executado por arquivo, como o manifesto convencional. A tentativa de juntar os quatro arquivos em um processo Bun reproduziu contaminação do contexto global happy-dom/React entre arquivos; os mesmos arquivos aprovam isolados, inclusive pela suite global. A tentativa não foi usada como resultado aprovado e está preservada em `/tmp/lilka-memory-automated-client-dom.log`.

Logs desta execução: `/tmp/lilka-memory-automated-full-suite.log`, `/tmp/lilka-memory-default-upgrade-expanded.log`, `/tmp/lilka-memory-updated-legacy-runner.log`, `/tmp/lilka-memory-automated-typecheck.log`, `/tmp/lilka-memory-automated-runtime-policy.log`, `/tmp/lilka-memory-automated-lint.json`, `/tmp/lilka-memory-automated-knip.log`, `/tmp/lilka-memory-automated-depcruise.log`, `/tmp/lilka-memory-automated-repo-health.log`.

## Fechamento da regressão após estabilização

A quarta execução integral recriou o manifesto após os ports de arquitetura e correções de UI: **1280/1280 batches, 1379 arquivos, 7071 testes / 86225 assertions / zero failures / 85 skips condicionais**, além de Cargo 17/17. Inclui os novos testes DOM de mutações pendentes, revisão suja e refresh após aplicação de melhoria: 3 pass / 34 assertions em processo isolado. [Resultado final e digests](memory-learning-automated-full-suite-complete-2026-10-05.json). Terceira execução após os ports também preservada em [evidência histórica](memory-learning-automated-full-suite-after-ports-2026-10-05.json). Os totais de assertions variam com cenários dinâmicos; cada relatório conserva o valor observado naquela execução.

Typecheck, Knip e dependency-cruiser repetidos após os novos testes: exit 0. Backend final após todos os mocks dos ports: 398 pass / 1624 assertions em 55 arquivos, com o skip de sandbox explicitado. Não houve chamada paga a modelo. Mutation testing continua separado da matriz macOS; nenhuma rubrica congelada foi reescrita.

A confirmação reforçada de Hooks exigiu também a resposta terminal visível do chat. Essa assertion revelou `SYSTEM_ONE_GRAPH_MISSING`: o Agent criado na fixture antiga tinha apenas modelId, sem grafo de decisão explícito. A fixture recebeu executionSequence e um pequeno Decision graph controlado conforme o contrato atual; a verificação de resposta terminal, execução do script e trace persistido foi mantida. O erro anterior foi preservado em `/tmp/lilka-memory-hooks-final-playwright-complete.log`; a nova execução está em `/tmp/lilka-memory-hooks-final-playwright-graph.log`.

O lint global final também aprovou (exit 0, 4474 arquivos): zero erros, 671 warnings e 105 infos, sem alterações nesta passagem. O gate de saúde continua explicitamente separado: score recuperado a 67,1, mas 355 diagnósticos ainda não presentes no baseline; não foi alterado threshold, baseline ou exame congelado para declará-lo aprovado. [Diagnóstico de arquitetura](memory-learning-architecture-regression-validation.md).

O inventário global de fechamento inclui 355 diagnósticos: 36 client / 144 other-server / 150 memória-improvements-skills / 25 testes. O inventário anterior de 354 é histórico e permanece preservado no artefato de arquitetura.

Confirmatória final dos Hooks, com resposta terminal reforçada: **15 pass / um skip LM Studio / zero failures / zero flaky, 54,1 s**, Firefox headless. Runtime completo incluiu executionSequence e Decision graph explicitamente configurados; resposta terminal visível e script completed com trace redigido/persistido após reload. O replay anterior travou exclusivamente aguardando load global de navegação Firefox; a prontidão do SPA agora espera DOMContentLoaded e conserva as assertions do painel/evento proprietário, sem aumentar timeout nem habilitar retries. Typecheck após a fixture e Knip: exit 0; freeze guard final 21 pass / 147 assertions; diff-check aprovado. [Evidência final dos Hooks](memory-learning-hooks-current-contracts-2026-10-05.json).
