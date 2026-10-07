# Skills de aprendizado: implementação e evidência

Data: 2026-10-05. Branch/workspace: `feature/action-surface`, checkout atual. Sem commits, troca de branch ou alteração de conta real. Este relatório cobre P3 e os executores de skill de P4; não fecha sozinho os marcos A/B ou Q1–Q3.

## Comportamento implementado

- Skills aprendidas possuem contrato `manifest.json.learning` versionado: domínio do projeto, gatilhos, exclusões e prioridade. Quando duas skills aplicáveis do mesmo domínio têm a mesma prioridade, a execução exige resolução explícita; não escolhe silenciosamente.
- Em AI SDK e ACP, o texto da tarefa seleciona a skill diretamente autorizada. O corpo `SKILL.md` selecionado é lido e incluído nas instruções antes da execução, mesmo quando a injeção geral de skills legadas está desligada. A fonte `skill:<id>` permanece no conjunto de instruções. Skills sem procedimento necessário geram erro explícito.
- Capabilities e permissões de skills de outro projeto são filtradas no servidor. Skills de projeto são armazenadas/executadas no path específico do projeto, por `skillStorageKey`.
- Pacotes aprendidos exigem frontmatter `name`/`description`, `SKILL.md`, manifestação de uso e contrato de scripts. Há limites de quantidade/tamanho e rejeição de caminhos inválidos, binários/NUL, arquivos duplicados e nomes de scripts duplicados.
- Edições aprendidas usam patches exatos `{path,before,after}` e digest da revisão-base; arquivos omitidos, scripts existentes e referências são preservados. CAS é rechecado dentro da transação serializada do writer de banco/filesystem.
- Memória promove conteúdo suportado como adição ao procedimento existente. Não substitui um procedimento rico por uma claim isolada.
- Scripts novos exigem validação real e digest persistido pelo servidor para o pacote exato. Flags de sucesso enviadas pela LLM não autorizam aplicação. A API de validação reautoriza conta/projeto depois do processo e verifica que a proposta continua pendente e inalterada.
- Aplicar um pacote não executa seus scripts. O smoke ocorre em diretório descartável com dados sintéticos, ambiente reduzido, limites de tempo/saída, grupo de processos encerrado, filesystem isolado e rede negada. Compara stdout e arquivos declarados; rejeita efeitos não declarados, symlinks e alteração do próprio pacote.
- A proveniência de skills derivadas de sinais é gravada na mesma transação do pacote (`skill_learning_sources`). Consultar/executar a skill revalida disponibilidade, hash, principal e projeto das fontes. Revogação impede consumo posterior, sem apagar silenciosamente o procedimento.

## Gates executados

Comandos locais reproduzíveis:

```sh
bun test test/integration/server/lilka/skills/skill-learning-package.integration.test.ts test/unit/server/lilka/modules/messages/domain/services/capability-context.formatter.test.ts test/unit/server/lilka/modules/messages/domain/services/agent-capability-resolver.service.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/ai.adapter.test.ts test/unit/server/lilka/modules/skills/domain/services/skill-script.service.test.ts test/integration/server/lilka/skills/skill-lifecycle-atomic.integration.test.ts
bun test test/e2e/lilka/memory-learning/cds-feedback-learning.e2e.test.ts test/integration/server/lilka/skills/skill-learning-package.integration.test.ts
bun test test/unit/server/lilka/modules/agency-versions/domain/repositories/agency-version.repository.test.ts test/unit/server/lilka/modules/knowledge-labs/knowledge-v2.services.test.ts test/unit/server/lilka/modules/improvements/domain/services/improvement-approval-policy.service.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/acp-workspace-bridge.test.ts
```

- O conjunto skill/selection/SDK/lifecycle passou: **50 pass, 0 fail, 171 assertions**, `/tmp/skills-finish-tests-final.log`. O teste SDK observa o procedimento selecionado no primeiro request real do adapter, usando transporte de modelo controlado; não é evidência de generalização semântica de uma LLM externa.
- C30/E05/E06 + pacotes: **10 pass, 0 fail, 46 assertions**, `/tmp/skills-linked-flow-tests.log`. Inclui SQLite em disco/reabertura, filesystem, subprocesso macOS real, publicação HTTP local com sucesso/falha e bloqueio após revogação. O fluxo C30 é mantido pela responsabilidade de validação; registrar o gate ACP de produção separadamente.
- Regressões adjacentes: **38 pass, 0 fail, 127 assertions**, `/tmp/skills-adjacent-regression-tests.log`. Doubles de DataSource agora expõem a API transacional real; expectativas de autoaprovação falham fechadas sem autoridade; argumentos ACP de contexto forjados são rejeitados sem efeito, enquanto chamadas legítimas continuam vinculadas ao contexto capturado.
- Typecheck das mudanças de skills sem erros próprios. O gate global final fica no relatório principal, pois outros módulos estavam sendo alterados em paralelo.

## Rastreabilidade e limites

| Cenários | Evidência local | Limite restante |
|---|---|---|
| SK01–SK05 | Seleção por gatilho/exclusão, prioridade/tie e ausência; SDK request antes de streaming; filtro de projeto | Consumo externo pelos Harness e UI real pertencem ao gate integrado |
| SK06–SK08 | Criação validada, pacote portátil, patch preserva arquivos, SQLite reaberto, CAS/projeto rejeitados | Q1 mantém política conservadora; revisão-base não é aprovação de mérito do script |
| SK09–SK11 | Processo macOS isolado, stdout/arquivo, falha/escape/efeito inválido/rede recusados | Linux/Windows sem backend conjunto filesystem+rede; dependências e scripts de rede ficam pendentes, não aprovados |
| SK12/E05/E06 | C30: aplicar, ler skill no trabalho seguinte, verificar publicação e rejeitar fonte revogada | Resultado de fixture controlada não equivale a publicação corporativa nem à validação ACP Auto de produção |

Scripts validados atualmente: `.sh` por `/bin/sh` e `.py` por `/usr/bin/python3`, sem dependências adicionais ou rede. Ausência de backend de isolamento mantém a proposta pendente. Não há execução sem isolamento como fallback.

Questões de política Q1–Q3 permanecem dependentes da resposta do usuário. Não transformar recomendação em aprovação implícita. O relatório de revisão independente apontou o filtro de autoaprovação baseado somente em paths de patches e a falta de screening de segredos nos sinais; ambos foram enviados ao responsável pelo runtime para correção e testes negativos antes de fechar o gate final.

Revisão adicional: clones internos preservam o vínculo às fontes aprendidas e não permitem copiar um procedimento cuja fonte já foi revogada. Helper de screening determinístico em `learning-payload-safety.helper.ts` rejeita credenciais reconhecidas em títulos, sinais, prompts e scripts; testes V03: 2 pass, 38 assertions. Este helper não detecta todo segredo possível; os gates de procedência, privacidade e aprovação continuam obrigatórios.

Gate complementar SK12/V03: `memory-skill-harness-export-guard.integration.test.ts`, **2 pass, 11 assertions**, valida banco em disco e arquivo antigo ainda presente: a exportação recusa antes de acessar/empacotar a árvore afetada, outro projeto segue independente.

Regressão Harness: `project-snapshot-comprehensive.integration.test.ts`, **26 pass, 154 assertions**, `/tmp/skills-snapshot-comprehensive-tests.log`. A falha pré-existente vinha de `Repository.update(id,{content})`: o UpdateEvent não contém conversationId, então a projeção ignorava a alteração. Agora a invalidação desconhecida é conservadora e agrupada, preservando a publicação de todas as coleções e o isolamento das projeções.

Gate de interface complementar: 16 chaves novas EN/PT/ES substituem copy visível/aria de Action Surface, catálogos MCP/capacidades/skills, geração delegada e editor de decisões. Nenhuma exceção de baseline ampliada e nenhuma lógica de editor alterada. `i18n.test.ts` + `MemoryEnginePanel.dom.test.tsx`: **10 pass, 21.665 assertions**, `/tmp/lilka-learning-ui-focused-localized.log`.

Compatibilidade de instalação existente: o bootstrap agora materializa todos os pacotes presentes no SQLite no root atual, mesmo quando nenhum registro precisa da migração de promptTemplate. Não importa arquivos antigos como autoridade nem apaga o diretório anterior. A fixture possui banco em disco com SKILL.md/script/referências, root novo vazio e arquivo antigo divergente; duas inicializações preservam SQLite e recriam todo o pacote no root novo. Sourceguard também vale para sincronização física.

Compensação C24 de SKILL: snapshot servidor preserva pacote, nome/descrição, metadata, permissões e bindings de fontes. O rollback compara o estado atual ao efeito registrado dentro da mesma transação SQLite/swap de diretório; rejeita alterações posteriores e outro projeto, restaura o pacote anterior sem executar scripts. Uma skill criada só pode ser removida enquanto permanece exatamente como registrada e não possui clones nem instalações dependentes. A aprovação/autorização/journal da proposta compensatória ficam no serviço de Improvements. Gate de skills: **13 pass, 44 assertions**, `/tmp/skill-compensation-tests.log`; typecheck de integração passou em `/tmp/skills-c24-v8-typecheck.log`.

Revisão P5: v7 sample19 repetiu exatamente a preferência de inglês para conversas futuras, mas a gramática ancorada não aceitava o enquadramento temporal. O FAIL v7 permanece no relatório congelado. Após liberação do congelamento, a gramática v8 reconhece enquadramentos duráveis EN/PT exclusivamente para preferência de idioma; mantém rejeição de tarefa temporária, negação, língua invertida, instruções extras, supersession e prefixo temporal aplicado a fatos de armazenamento. Regressão determinística: **19 pass, 132 assertions**, `/tmp/memory-grader-v8-tests.log`. Novas rodadas ACP são responsabilidade do gate P5; esta correção não converte retroativamente resultados v7 em PASS.

Recovery da criação aprendida: `operationKey` é interno ao servidor, ausente dos DTOs públicos. A mesma transação SQLite que cria o pacote/grant registra digest canônico do input, ID real e snapshot completo em `skill_create_requests`. Replay após interrupção retorna o ID existente somente quando input e pacote/metadata/procedência/permissões continuam idênticos; payload divergente e trabalho posterior exigem revisão. Fixture reabre o banco entre commit e retry e confirma ID único, arquivos preservados e grant atômico; novo grant posterior bloqueia replay/compensação. Gate atualizado: **15 pass, 55 assertions**, `/tmp/skill-create-recovery-tests.log`; typecheck `/tmp/skills-create-recovery-typecheck-final.log`.

Recovery equivalente de atualização: `applyReviewedPackage` também recebe operationKey interno e registra `skill_package_requests` com digest de input e `{snapshot}` na própria transação do pacote. Replay do efeito exato reconcilia o recibo antes de exigir a base antiga; alteração de input ou pacote posterior não passa. Fixture reabre SQLite após atualização, confirma ID/snapshot/recibo e preserva uma edição posterior ao recusar replay. Gate atualizado: **16 pass, 61 assertions**, `/tmp/skill-package-recovery-tests.log`; typecheck `/tmp/skills-package-recovery-typecheck.log`.

Atualização Q1 — resolvida por autorização explícita do usuário: “Sim, seguir a política existente após validação”. Esta decisão substitui os registros históricos de bloqueio conservador Q1 acima. Pacotes com scripts continuam pendentes sem validação; um resultado aprovado pelo subprocesso isolado grava digest exato no SQLite e chama a política existente de melhorias. Preferência automática desligada mantém a proposta pendente; ligada, o backend revalida autoridade, fontes, pacote e CAS antes de aplicar. Nenhum `requiresReview=true` independente é removido ou ignorado, inclusive sem justificativa textual; propostas antigas que ainda carregam esse hold continuam manuais. Aplicar não executa scripts.

Gates Q1/C30 em SQLite real e sandbox macOS: aprovação automática on/off, ausência de recibo com flags falsas, subprocesso que falha, holds manuais com/sem reason, revogação de fonte/troca de conta/edição da proposta durante o processo e alteração da base durante a validação. Chamadas concorrentes autorizadas compartilham a mesma promise de validação; o teste confirma um único pacote/grant e ausência dos arquivos de efeito do script no diretório aplicado. **21 pass, 112 assertions** com a regressão completa de pacote/recovery em `/tmp/skills-q1-complete-tests.log`. O backend continua fail-closed em plataformas sem isolamento conjunto de filesystem/rede. Nenhuma chamada paga ou arquivo P5 congelado foi alterado nesta etapa.
