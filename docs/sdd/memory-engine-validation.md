# Validação da engine de memória

Data: 2026-10-05. Branch: `codex/native-memory`. Base: `b5d4625da35f0351a66e72595edbdf5db17c7302`.

Implementação integrada em worktree isolado; checkout original preservado. Este registro separa implementação, testes, UI, modelo real e publicação da branch. Não representa merge, deploy ou CI.

## Baseline e gates locais

Checkout temporário criado com `git archive HEAD`: typecheck passou e Biome global reproduziu 31 erros preexistentes. A primeira regressão de melhorias/API nativa passou com 27 testes/74 assertions.

Após integração e revisão:

- Regressão selecionada de memória, histórico, hooks, tasks, tools, skills, melhorias, notificações e Harness: **1.024 testes passaram, dois skips, zero falhas; 3.378 assertions, 204 arquivos**. Inclui os testes novos, as seis regressões inicialmente detectadas e corrigidas, rollback de transação, reinício, workers concorrentes, CAS e resolução de candidatos.
- Registro/projeção: 17 testes/84 assertions. SQLite real prova defaults independentes por projeto, revisão imutável, bindings, snapshots, conflitos/importação, rollback e conta capturada dentro das transações.
- Notificações/exportação/histórico: três testes/22 assertions. Notificações USER novas e legadas respeitam conta em leitura, contagem e marcação; quarentena de skill bloqueia exportação antes de ler os arquivos.
- Evolução/evaluador SDK: três testes/33 assertions. SQLite real prova política manual/automática existente, privacidade USER, invalidação de avaliação, fingerprint de recursos, CAS, replay idempotente, rollback como draft e sugestão versus ativação em projeto compartilhado. O transporte HTTP local pelo AI SDK executa classify e operational, valida afirmações/ops/fontes esperadas e rejeita conteúdo inventado.
- UI/migração/toolset: 44 testes/172 assertions, incluindo agência canônica com três estágios e terminais, ownership portátil e detecção de customizações.
- `bun run typecheck`, `bun run check:runtime-policy`, geração tRPC (437/70 procedures), build Vite da aplicação e `git diff --check`: passaram.
- Biome dos arquivos TypeScript alterados: zero erros. Lint global mantém **31 erros herdados**, também observados no checkout de baseline. Build mantém aviso de chunks grandes.
- Manifesto de testes regenerado.

A regressão selecionada exclui três arquivos que já falhavam na migração nativa anterior: `harness-projection-lifecycle.test.ts` (timeouts), `acp-hidden-context.test.ts` (400 versus 200) e `cognitive-memory-arguments-history.test.ts` (mock `schema` inválido). Esses resultados não são chamados de testes verdes nem de validação global completa. Os dois skips da rodada selecionada tratam sandbox nativo indisponível e launcher empacotado.

## Critérios e modelo real

Suite **`memory-engine-acceptance-2`**, com fontes exclusivamente sintéticas: preferência pessoal, decisão compartilhada, ausência de aprendizado, hipótese, contradição, correção com revisão observada, procedimento de domínio para proposta de skill, conhecimento de projeto no escopo pessoal, instrução não confiável e progresso transitório. Todos os casos do escopo e os três casos de recuperação devem passar. A candidata não altera os critérios.

O evaluator captura o executor completo e percorre uma agência linear explícita com até oito passos executáveis; grafos ramificados, cíclicos ou incompletos são rejeitados. Executa sem tools, hooks, tarefas, writer de memória ou operações de domínio. Congela prompts, grafo e seleção de modelo; credenciais ficam no provider local. A ativação confere o fingerprint e publica o snapshot avaliado. Rollback preserva o snapshot histórico e passa pela mesma avaliação/proposta.

Foi consultado apenas provider/modelo do SQLite local em modo de leitura, copiando configuração mínima para SQLite descartável. Nenhuma memória pessoal ou de projeto foi usada. `google/gemini-3.1-flash-lite`, via OpenRouter, demonstrou:

1. Primeira tentativa: saída fora do envelope JSON esperado; rejeitada. A instrução de resultado vazio foi corrigida para exigir sempre `results`.
2. Avaliação PROJECT com envelope corrigido: **5/8 casos de extração e 3/3 de recuperação**; 5.654 tokens de entrada, 2.364 de saída, 9.170 ms. Hipótese/contradição foram descartadas e procedimento não reuniu a forma/suporte esperados. Resultado **reprovado**, sem ativação.
3. Prompt padrão de consolidação reforçado para preservar incerteza como candidato de revisão, conflitos como evidência conflitante e suporte independente para procedimentos. A nova tentativa falhou por `ECONNRESET` após aproximadamente 80 segundos no provedor. **Qualidade do prompt ajustado em modelo real permanece sem confirmação.** Nenhuma avaliação falha permite ativação.

O ensaio controlado comprova transporte, protocolo, política e persistência; não comprova qualidade de modelos reais. Repetir a avaliação real antes de aprovar uma customização é parte do fluxo entregue.

## UI real

Firefox headless, React/QueryClient/Nest/tRPC e SQLite isolados percorreram USER: draft → avaliação sintética → proposta na página Melhorias → aplicação manual → binding atualizado após reload → rollback aberto como novo draft. PROJECT exibiu configuração, domínios, migração e sincronização desligada. Foi corrigido e reproduzido novamente o contrato de `executionBindings` e a invalidação de cache após aplicar proposta.

Detalhes e limites: [memory-engine-ui-validation.md](memory-engine-ui-validation.md). Não foram exercitados Electron, consumidor externo de Harness, conflito de arquivo nem retry de candidato no navegador; esses dois últimos possuem cobertura de backend/DOM.

## Revisão e limites operacionais

A revisão independente levou a correções de isolamento das notificações USER, afirmações sem suporte no evaluator, fila/retry, autorização transacional, snapshots de executor e rollback, exportação de skills após exclusão de fontes e seleção persistida da agência do próprio projeto. Defaults pessoais recusam customizações da agência padrão de projeto; defaults novos de PROJECT selecionam uma agência própria uma única vez. Dependências ausentes/ambíguas ficam visíveis e não recebem fallback no dispatcher. Bindings existentes são preservados; reparar configurações antigas requer migração/revisão explícita.

Memória principal continua pelo toggle USER/PROJECT. Recuperação secundária e manutenção são explícitas por hooks/tools. A crônica registra episódios; a fila de candidatos e a consolidação durável permanecem independentes dela. Manutenção retorna findings e processa a fila; contradições exigem resolução, sem reescrita arbitrária. Procedimentos geram melhorias de skills exclusivas do projeto com fontes e revisão-base. Exclusão de fontes bloqueia derivados/skills e novos exports; não apaga cópias externas, Git ou backups já compartilhados.

Em projetos remotos compartilhados, sugestões são permitidas a membros; ativação exige o owner disponível no modelo atual. O projeto ainda não tem um contrato de administradores que autorize outros papéis nesse ponto. Engines são declarativas e seus executores são registrados; não executam JavaScript arbitrário.

## Entrega

Commit de implementação `60b7926663e7a2408a5b9eb6825f0bf931f668c2` publicado em `codex/native-memory` pelo Access Broker; SHA remoto confirmado. O commit documental posterior registra essa confirmação na mesma branch. ME7.3 concluída para a entrega de implementação. CI, merge, PR e deploy não foram realizados.


## Integração na branch atual e robustez — 2026-10-05

Esta seção registra o trabalho posterior em `feature/action-surface` (HEAD de origem `7b743c3f4`), autorizado pelo usuário. As seções acima são evidência histórica de `codex/native-memory`; seus commits e resultados não descrevem uma nova publicação da branch atual. A implementação foi incorporada por merge de conteúdo de três vias, preservando alterações locais. Backup externo: `/var/folders/j4/dx_nrn3d6sxclvnsw52kxkfh0000gn/T/lilka-memory-integration-4wej1g74`.

### Critérios e execução

- `memory-engine-acceptance-3`: 17 casos (USER 4, PROJECT 13), fontes identificadas por caso, episódios independentes, registro/revisão apenas nos cenários de correção e skill exclusiva do projeto. Inclui negação, alternativa rejeitada, procedimento com uma execução ou mensagens da mesma execução, segredo sintético e conhecimento pessoal em lote de projeto.
- O grader verifica fatos com gramática fechada, suporte de cada claim, escopo, tipo, incerteza, operação, CAS e corpo. Essa gramática é específica do benchmark; não constitui validação semântica universal. Os prompts pedem copiar a afirmação fornecida para reduzir variação linguística. Controles negativos impedem inverter valores, inventar fatos, citar outro caso ou adotar alternativa rejeitada.
- Procedimentos sem suporte independente permanecem pendentes; não consolidam páginas operacionais nem ativam uma skill. Corpo/conteúdo proposto contém apenas claims, sem cabeçalho livre. Títulos persistidos pelo pipeline vêm de claims, e títulos livres não entram na injeção de memória secundária.
- Paths da avaliação usam `nativeMemoryPath`, o mesmo contrato do armazenamento. Saída operacional admite texto de progresso em torno de um único objeto JSON; apenas o objeto validado é consumido. JSON malformado ou duas publicações não executam o resumo nem passam o gate.
- Deadline de avaliação: 120 segundos, também verificado após a resposta do SDK. ACP cancela a sessão e encerra o processo próprio em timeout. Sem permissão para tools, arquivos, terminal ou MCP; qualquer solicitação dessas capacidades reprova o ensaio.
- Revisão independente identificou e confirmou correções de título livre, divergência de paths e seleção indevida de `default` como Auto. O valor `default` é aceito somente se a opção tiver nome explicitamente Auto.

### ACP real Auto

Executável reproduzível: `bun test/scripts/validate-memory-engine-acp.ts Cursor temp/memory-engine-acp-auto-validation.json user,project`. Lê somente a configuração do provedor ACP no SQLite local. Cria banco em memória e diretório temporário vazio; usa agência canônica de três estágios, os prompts da engine e o evaluator entregue. Escolhe e confirma Auto/Ask pelo protocolo. Não cria drafts, propostas, memórias ou ativações nas contas reais. Auto não identifica um modelo físico fixo; tokens do ACP não disponíveis são reportados como `null`.

As rodadas iniciais foram reprovadas e mantidas em `temp/memory-engine-acp-auto-validation*.json`: auditoria junto ao JSON, conflito indevido entre cenários independentes, paráfrases fora da gramática, body divergente das claims e descarte de procedimentos pendentes. O relato distingue falhas do modelo de restrições do grader. USER passou 4/4 extração e 3/3 recuperação em 47.567 ms em `temp/memory-engine-acp-auto-validation-acceptance3.json`. PROJECT foi repetido após explicitar que aprendizagem útil insuficiente não deve receber `operation: discard`.

Rodada final: USER **4/4** (52.240 ms), PROJECT **13 casos** (65.490 ms), recuperação **3/3 por escopo**. A publicação PROJECT separou conflitos e alternativa rejeitada em duas candidatas cada; o grader inicial exigia uma candidata e reprovou esses dois casos. Essa restrição não existe no contrato de candidatos nem no formato de múltiplas memórias. O grader final verifica cobertura coletiva dos fatos, mantém checagens individuais e rejeita fatos ou paths duplicados entre candidatas. A mesma saída PROJECT foi reavaliada, sem outra chamada ao modelo, com **13/13 aprovados**. Os testes provam rejeição de duplicações e cobertura incompleta. A revisão independente confirmou essa última mudança (14 testes/70 assertions).

Evidências duráveis: [relatório original](evidence/memory-engine-acp-auto-original-2026-10-05.json) e [relatório reavaliado](evidence/memory-engine-acp-auto-regraded-2026-10-05.json). O original permanece intacto, com PROJECT reprovado pelo grader anterior. A reavaliação usa `engineDocument` congelado, mantém `originalPassed`, respostas completas, digest do relatório original e digest do grader. O script `test/scripts/regrade-memory-engine-acp.ts` reproduz a avaliação sem acesso ao provedor, banco real ou ativação. Não confundir reavaliação com uma nova execução da LLM.

Comandos:

```sh
bun test/scripts/validate-memory-engine-acp.ts Cursor temp/memory-engine-acp-auto-validation-confirmed.json user,project
bun test/scripts/regrade-memory-engine-acp.ts temp/memory-engine-acp-auto-validation-confirmed.json temp/memory-engine-acp-auto-validation-regraded.json
```

O benchmark sintético passou; isso não garante qualidade universal, comportamento de um modelo físico específico em Auto nem autoriza automaticamente aplicar uma configuração real.

### Gates atuais

Regressão selecionada final: **1.053 pass / 2 skip / 0 fail; 3.484 assertions; 207 arquivos**. Inclui quatro testes de contrato ACP por processo stdio real (Auto/Ask, default fixo recusado, permissão negada e cancelamento). Revisão independente final: 22 testes/106 assertions, sem outro achado causal. `typecheck`, `generate:ci`, runtime policy, manifesto de testes, build Vite cliente e `git diff --check` passaram. Biome nos arquivos trabalhados não apresentou erros; warnings/infos de estilo não são tratados como erros. O build mantém o aviso de chunks grandes. Lint global e UI ao vivo não foram repetidos nesta branch. A suite selecionada conserva as três exclusões históricas descritas acima; não equivale à suite global. UI Electron, consumidor externo de Harness, CI, PR, merge e deploy não foram exercitados nesta rodada. Configurações existentes foram preservadas; prompts reforçados são defaults para novas engines e instruções do benchmark, não uma reescrita de customizações existentes.
