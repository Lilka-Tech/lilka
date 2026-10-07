# Revalidação após decisões Q1–Q3

Data: 2026-10-05. Branch/workspace atual; sem commit, publicação ou migração de dados reais.

Estado final: **as duas lacunas desta correção foram fechadas na matriz macOS/Electron**. E07 Kiro passou pelo dispatcher de produção; C22 Kiro puro concluiu evolução para USER e PROJECT com engine padrão v2. Resultados e limites finais estão no fim deste documento; seções anteriores preservam o estado e as falhas de cada etapa.

## Decisões e mudanças

- Q1: skills com scripts seguem a aprovação automática existente após receipt servidor da validação real do digest exato. Aplicação não executa scripts. Holds manuais, autoridade, fontes, principal e CAS continuam obrigatórios.
- Q2: conversas de projeto são compartilhadas. Fontes canônicas desse projeto podem fundamentar melhorias PROJECT, visíveis às outras contas. Memórias USER continuam privadas; fontes estrangeiras, alteradas ou históricas não canônicas não autorizam compartilhamento. Sinal USER misto com rotas privadas e compartilhadas permanece aguardando resolução; não há divisão automática.
- Q3: entrega macOS/Electron, cotas ACP Kiro autorizadas. Claude não é requisito dessa matriz; sua falha de quota histórica não foi convertida em aprovação. Kiro não expôs seletor Auto/modelo, então os testes registram o default real.

## Resultados sem cotas

| Gate | Evidência e resultado |
|---|---|
| Skills com scripts | 21 testes / 112 assertions: auto on/off, fake flags, falha, holds, source revogada, troca de conta, edição da proposta, stale base, concorrência e recuperação. Sandbox macOS e SQLite reais; aplicação sem reexecução. [Skills](memory-learning-skills-validation.md) |
| Compartilhamento/autoridade | 44 testes / 238 assertions; revisão posterior 27 / 153. Conta B lê proposta compartilhada de conversa PROJECT; fontes e targets estrangeiros/alterados bloqueados; USER privada. Desabilitar engine USER de origem bloqueia drain/apply PROJECT; catálogo truncado anuncia incompletude. [Runtime](memory-learning-runtime-validation.md) |
| Evolução C22 SDK | 4 testes / 99 assertions com evaluator/AiPort reais e servidor LLM localhost controlado, sem key/cota: draft, baseline/candidata, proposta, política, CAS e SQLite reaberto. [Baseline](memory-learning-baseline-validation.md) |
| Electron E04 | App Electron real, AuthContext e account sync locais reais; identidade cloud sintética controlada. A/B salvam e releem memórias isoladas; PROJECT salva e releitura funciona com sincronização desligada. Após encerrar/reabrir processo app e servidor, banco em disco preserva A, B e projeto compartilhado com B. [UI](memory-learning-electron-e04-ui.json), [Restart](memory-learning-electron-e04-restart.json) |
| Regressão UI | NativeMemoryPanel DOM: 2 testes / 14 assertions, hidratação/troca de conta e preview por principal |
| Qualidade | Geração tRPC, typecheck, build cliente, runtime policy e diff-check aprovados. Novos checks são focados nas mudanças; a suite global histórica não representa uma nova execução do manifesto atual |

A fixture persistente usa diretório imediato `/tmp/lilka-memory-noquota-*`, realpath canônico e rejeita symlinks antes abrir banco/boot Nest. Reutiliza IDs de diagnóstico/proposta entre boots. Ao habilitar Harness pelo endpoint real, a projeção foi materializada em `.agents/memory/memory.md` e relida em disco; [resultado](memory-learning-electron-e04-projection-success.json), [conteúdo das três projeções](memory-learning-electron-e04-file-readback.json). A tentativa inicial falhou porque a fixture omitia `ContextCompressorAgentSeed` do bootstrap real; o seed foi incluído e o FAIL original preservado. Script reproduzível: `test/scripts/validate-memory-electron-noquota.cjs`; usar somente fixture própria e CDP do Electron próprio. Auth cloud controlada não equivale a login cloud real.

## ACP Kiro e limites anteriores à correção

O dispatcher/transport Kiro foi executado. A primeira fixture conflitava com `send_task` obrigatório; a rodada confirmatória usou `parallel_branch`, sem ponte de handoff. Kiro ainda retornou prosa antes do JSON; parser estrito recusou. E07 continua FAIL, sem remover prefixos ou reinterpretar saída como aprovada. [Confirmatória](memory-learning-production-acp-kiro-episode-confirmatory.json). Todas as tentativas anteriores permanecem nos relatórios.

C22 ACP puro ainda é uma lacuna de implementação: captura/validação da agência exige modelo SDK com tools e o evaluator chama AiPort SDK diretamente. O ciclo SDK local aprovado e o dispatcher ACP aprovado separadamente não provam evolução completa C22 via Kiro. Corrigir essa fronteira e validar contrato estruturado pelo Kiro são próximos passos concretos.

Linux native mutation é gate separado do repositório: Docker/Rust/Cargo disponíveis, cargo-mutants 25.3.1 ausente; baseline Linux não executado. Windows/Linux não integram a matriz do produto escolhida. Não alegar cobertura desses ambientes, transação atômica de grupo, publicação ou segunda execução consumidora por LLM não realizadas.

## Reprodução Electron isolada

1. Iniciar `start-memory-learning-ui-fixture.ts` com `LILKA_MEMORY_UI_STORAGE_DIR=/tmp/lilka-memory-noquota-e04`, `LILKA_MEMORY_UI_ACCOUNT_FIXTURE=true` e `LILKA_MEMORY_UI_PORT=5135`.
2. Iniciar Electron real com `VITE_DEV_SERVER_URL=http://localhost:5135`, perfil separado `/tmp/lilka-memory-noquota-electron-profile` e CDP 9339. Não usar o perfil real nem colocar o perfil Electron dentro da raiz do banco da fixture (Chromium cria symlinks de lock).
3. Usar `LILKA_MEMORY_UI_PROJECT_ID` retornado pelo servidor em `node test/scripts/validate-memory-electron-noquota.cjs`. A execução exige marcador HTTP da fixture persistente e ID correspondente antes escrever.
4. Encerrar/reabrir processos próprios sobre o mesmo SQLite e perfil; rodar com `LILKA_MEMORY_UI_READ_ONLY=true`. [Reprodução final](memory-learning-electron-e04-repro.json).

Os dois achados da revisão independente Q2 foram corrigidos e revalidados. A revisão também encontrou escapes de symlink e seeds não idempotentes na fixture; correções restringem raiz imediata em tmp, conferem root antes mkdir e árvore antes boot, e reutilizam IDs existentes. Lint dos dois arquivos de fixture passou após formatação.

## Correção autorizada das lacunas ACP

O usuário autorizou implementar as lacunas restantes. Execução na mesma branch/workspace, sem publicação.

| Fase | Responsabilidade | Critério de conclusão |
|---|---|---|
| ACP-1 | Captura, bindings e executor congelado | Agência ACP sem modelo SDK pode ser capturada e executada; mantém escopo, identidade, revisão, configuração e autoridade |
| ACP-2 | Avaliação isolada e publicação | Sessão ACP sem ferramentas de trabalho autorizadas ou hooks; acesso a dados externos, escrita fora da avaliação e shell arbitrário bloqueados; uma única publicação estruturada validada pelo servidor, texto livre não é resultado |
| ACP-3 | Integração real Kiro | E07 diagnóstico→proposta→validação→aplicação e C22 draft→baseline/candidata→avaliação→proposta→aprovação/CAS→reabertura, usando caminhos reais |
| ACP-4 | Revisão e regressão | Casos negativos de publicação inválida/duplicada, escopo, drift, cancelamento/deadline, retomada e SDK existente; geração/typecheck/build/policy; FAIL anteriores preservados |

Os arquivos históricos de rubrica e fixtures v9 permanecem referência congelada. Mudança autorizada no executor exige novas evidências e hash próprio; resultados antigos não são reapresentados como testes do código novo.

### Gates após a implementação ACP

- Executor congelado ACP sem fallback SDK, publicação e evolução: 32 testes / 395 assertions; cobertura adicional de troca dos bytes do wrapper/companion, aplicação e reabertura SQLite: 1 teste / 143 assertions. Configuração e identidade efetiva do executável integram o digest da avaliação.
- Regressão dos adapters, incluindo sandbox real macOS: 277 passaram / 818 assertions / 33 arquivos; um skip condicional para plataforma sem sandbox, zero falhas (`/tmp/lilka-acp-gap-final-adapters.log`).
- Contrato/grader e ciclo SDK/ACP: 20 passaram / 278 assertions (`/tmp/lilka-acp-gap-final-contract-cycle.log`). Pipeline de memória, registry e privacidade: 19 / 117; MCP stdio real: 1 / 9; painel da engine: 1 / 19. Fronteiras de arquitetura: 366 / 8.333.
- Geração tRPC, typecheck, build cliente, runtime policy e diff-check passaram. Não houve nova suite global completa nem execução do gate Linux separado.

O primeiro teste real com publicação estruturada falhou antes da inicialização por autenticação isolada. O launcher foi corrigido para usar o companion ACP empacotado do Kiro, mantendo argumentos e autenticação temporária mínima; o wrapper consulta o Keychain antes de encaminhar ACP. A inicialização pelo gerenciador real passou sem ampliar permissões do sandbox. Na segunda rodada, o Kiro gerou o diagnóstico, mas informou que o publisher MCP não estava disponível; a ausência de publicação validada manteve a rodada como FAIL. [Round 2 preservada](memory-learning-production-acp-kiro-structured-episode-round2.json). Essas provas de inicialização e geração não equivalem à conclusão de E07 ou C22.

### E07 Kiro concluído

O helper MCP agora é copiado para o diretório temporário privado e seu stdio real foi validado no sandbox. A rodada 3 chegou ao publisher, mas a permissão nativa bloqueou a chamada; a rodada 4 confirmou que `--trust-tools` não resolveu a permissão MCP. Ambas permanecem FAIL nos relatórios originais. A correção final usa um perfil Kiro descartável, com `tools` e `allowedTools` contendo somente `@lilka-publication/{publisher}`, sem recursos, hooks, MCPs externos ou powers. O adapter exige confirmação desse perfil e bloqueia alterações de modo, preservando opções de modelo suportadas. A configuração segue o mecanismo de nomes MCP exatos da [referência oficial do Kiro](https://kiro.dev/docs/custom-agents/configuration-reference/).

**Rodada 5 aprovada: 1 teste / 21 assertions, 27,48 s.** Kiro real pelo dispatcher e adapter de produção publica o diagnóstico no callback validado; serviços reais executam SQLite, proposta, validação de scripts, aprovação e aplicação da skill. O próximo trabalho controlado lê a skill revisada, verifica readback de sucesso e falha e testa deduplicação/revogação. O consumidor posterior é controlado pela fixture, não uma segunda execução LLM. [Resultado real](memory-learning-production-acp-kiro-structured-episode-round5.json). C22 Kiro permanece sob execução até baseline/candidata e reabertura comprovadas.

### Primeira rodada C22 Kiro — falha semântica preservada

USER concluiu bootstrap, ativação, baseline/candidata (12 casos em cada avaliação), idempotência, CAS e reabertura SQLite. PROJECT publicou resultado estruturalmente válido, mas a candidata inicial aprovou somente 26/28 casos: referência de uma segunda fonte necessária omitida e conteúdo de hipótese contaminado por instrução de retenção/estado confirmado existente. A candidata PROJECT não foi ativada, e suas fases posteriores não foram executadas. [Relatório original](memory-learning-kiro-engine-evolution-round1.json). A correção reforça regras genéricas da engine default, sem alterar casos, rubrica ou prompt congelado do exame.

A revisão independente também exigiu remover imagens na fronteira isolada, recusar opções/modelos solicitados ausentes no discovery e bloquear troca de agente por notificações de configuração. As três correções passaram em regressões sem modelo: 14 testes / 63 assertions; regressão ampliada: 75 passaram / 397 assertions, um skip condicional de plataforma. Modelo e perfil não podem ser substituídos silenciosamente. Esses gates não convertem a avaliação PROJECT reprovada em aprovação.

### Engine padrão v2 e atualização conservadora

As regras agora distinguem conhecimento novo de instruções de retenção, bookkeeping e estado existente; mantêm preferências/políticas duráveis imperativas; preservam hipóteses úteis para revisão; exigem todas as referências diretamente relevantes e contam suporte independente por episódio. Não incluem IDs, respostas esperadas ou valores particulares do exame.

Templates `system:user:v2` e `system:project:v2` são novas revisões imutáveis. Novos scopes usam v2; o catálogo de scopes existentes a oferece sem alterar a revisão ativa, configuração, template v1 ou customizações. Para atualizar uma engine existente, criar draft com `sourceRevisionId` do template v2, avaliar e propor/aprovar pela política atual. O draft conserva a agência e o modelo configurados do executor existente. Não houve migração ou ativação em dados reais.

Gates do responsável: 31 testes / 326 assertions, pipeline 1 / 21 e typecheck. Revisão independente: upgrade/evolution/ciclo SDK-ACP/runtime, 8 testes / 199 assertions; typecheck e Biome configurado aprovados. A confirmação semântica real v2 é registrada separadamente, sem converter a rodada 1 reprovada em aprovação.

### C22 Kiro v2 concluído

**Rodada 2 aprovada: 1 teste / 18 assertions, 248 s.** Seis publicações estruturadas reais: USER, 12/12 casos na candidata inicial, baseline ativa e candidata seguinte; PROJECT, 28/28 em cada uma dessas três avaliações. São 120 avaliações de casos do mesmo corpus de 40 casos, não 120 casos distintos. [Relatório completo](memory-learning-kiro-engine-evolution-round2.json).

O fluxo exercita captura ACP sem modelo SDK, evaluator e grader atuais, criação de draft, avaliação, proposta pendente, aprovação/aplicação, replay idempotente, recusa de CAS obsoleto e reabertura SQLite com revisão e proposta persistidas. AiPort/modelo SDK falham se chamados pela fixture; não houve fallback. A baseline inicial não configurada permanece reprovada no relatório de bootstrap; após ativação, baseline e candidata reais precisam passar. A montagem de dependências e identidades da fixture é controlada, com serviços, banco e adapter ACP reais; não representa bootstrap Nest completo ou login cloud da aplicação. Modelo Kiro segue o default real, não exposto pelo ACP.

Revisão independente fechou os achados de imagem, configuração/modelo e troca de perfil por notificações. A revisão dos prompts v2 não encontrou tuning por respostas ou IDs do exame. [Hashes e preservação dos oito arquivos históricos](memory-learning-acp-executor-freeze-readback.json). O evaluator autorizado mudou; rubrica, fixtures e prompt congelados permanecem intactos.

E07 e C22 estão concluídos para esta correção. O consumidor posterior de E07 continua controlado, e o baseline nativo Linux, CI/publicação e uma nova suite global completa não foram executados nesta rodada. Os gates locais atuais e a validação Electron anterior são provas distintas, conforme a matriz escolhida.

[Manifesto dos gates finais desta correção](memory-learning-acp-gap-final-gates.json): testes focados, resultados reais Kiro e geração/typecheck/build/policy/Biome/diff-check; contagens sobrepostas não são somadas como total único.
