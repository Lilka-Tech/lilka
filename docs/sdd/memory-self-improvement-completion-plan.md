# Plano de conclusão de memória e autoaperfeiçoamento

Data: 2026-10-05. Workspace: Lilka, branch feature/action-surface. Estado: **implementação local entregue e revisada; marcos A/B abertos por decisões e gates de ambiente descritos no acompanhamento abaixo**.

Este plano reúne as pendências para concluir a memória nativa e integrar aprendizado por feedback com skills, prompts, agências e Melhorias. Cada task liga uma entrega a cenários e evidências verificáveis. Ele complementa os planos anteriores e passa a ser o acompanhamento das próximas fases, sem substituir o histórico de resultados.

Referências: [plano da engine](memory-engine-implementation-plan.md), [validação atual](memory-engine-validation.md), [migração nativa](native-memory-migration-plan.md) e [validação de UI anterior](memory-engine-ui-validation.md).

## O que significa concluir o escopo

“100%” significa que **todos os requisitos e cenários obrigatórios da matriz de entrega escolhida foram executados e aprovados**, com evidência na mesma revisão do código. Não significa provar todo comportamento possível de uma LLM. Cobertura de linhas, benchmark sintético, typecheck e número de testes são evidências complementares; não substituem a execução dos fluxos de produto.

Nenhuma task termina somente com código escrito, mock passando ou proposta gerada. A conclusão exige efeito persistido, leitura posterior, tratamento de falhas e execução observável quando o requisito inclui uso no app. Caso um teste obrigatório esteja indisponível, o marco permanece incompleto; registrar ambiente, causa e caminho para desbloquear.

Haverá dois marcos:

- **Marco A — Memória nativa comprovada:** ciclo de hooks, memória, projeção, recuperação e UI validado no ambiente real da matriz escolhida, sem exclusões obrigatórias pendentes.
- **Marco B — Aprendizado e autoaperfeiçoamento integrado:** feedback produz o destino correto, skills orientam uma execução posterior e Melhorias aplica alterações validadas conforme a política existente, sem vazamento, duplicação ou ciclos recursivos.

## Evidência disponível e lacunas atuais

| Área | Evidência disponível | O que ainda falta provar ou construir |
|---|---|---|
| Persistência e engine | SQLite, revisões, candidatos, hooks, tools, projeção e UI implementados; testes locais documentados | Ciclo integrado na branch atual, reinício real, troca de conta durante execução e consumidor externo do Harness |
| Regressão | 1.053 pass, 2 skip, 0 fail, 207 arquivos selecionados; typecheck, geração tRPC, build e runtime policy passaram na rodada anterior | Suite global e reprodução das três exclusões; confirmar pertinência dos skips à matriz escolhida |
| LLM | ACP Auto real: USER 4/4; PROJECT 13/13 no grader final; recuperação 3/3 por escopo | Nova execução após congelar o grader; casos fora do conjunto usado para ajuste, português e outros formatos; comportamento pelo dispatcher de produção |
| Skills | Memória propõe melhoria de skill existente, com evidência e revisão-base; Melhorias já cria skills e sincroniza arquivos | Criação pela engine, diff que preserve SKILL.md, scripts novos validados, exclusividade por projeto/domínio e seleção antes do trabalho |
| Feedback | Agência Self Improvement e alvos memory, memory_engine, skill, agent_prompt, agency já existem | Contrato comum de sinais, diagnóstico e encaminhamento entre memória e Melhorias |
| Aprovação e privacidade | Autoridade server-side de engine e isolamento de memória possuem testes | Provar autoridade para todos os novos alvos e para aplicação automática, inclusive API direta; política de feedback privado em projeto compartilhado |
| Operação | Relatórios originais e reavaliados preservados | Registro reproduzível de execução, budgets, retries, efeito posterior e desligamento independente |

A rodada PROJECT foi reavaliada porque a LLM produziu candidatas distintas para fatos distintos, e o grader anterior exigia uma candidata por cenário. Essa correção é válida e está testada, mas não é uma nova execução do modelo com critérios previamente congelados. O gate final precisa dessa nova execução.

As exclusões históricas são harness-projection-lifecycle.test.ts, acp-hidden-context.test.ts e cognitive-memory-arguments-history.test.ts. Os skips tratam sandbox nativo indisponível e launcher empacotado. Não pressupor que falham hoje nem removê-los para obter uma suite verde: reproduzir com comandos, dependências e limites adequados.

## Decisões preservadas

1. SQLite é a autoridade; Markdown é projeção para compartilhamento com Harness.
2. PROJECT é compartilhado; USER é privado por conta. O servidor determina o proprietário, inclusive durante tarefas longas.
3. Projeto usa a raiz de Harness dedicada ou .agents/memory; memória de usuário fica sob ~/.lilka/memory com isolamento por proprietário. Validar o layout exato resolvido no código e exibido no app; não fundir contas numa pasta comum.
4. A principal fica em memory/memory.md e depende dos toggles USER/PROJECT. Hooks controlam extração e recuperação secundária.
5. A cópia do projeto acompanha Sincronizar Harness; SQLite funciona com sincronização desligada.
6. Edições externas sem conflito são importadas; conflitos exigem resolução explícita.
7. Defaults também atendem projetos existentes, preservando hooks personalizados ou desativados e configurações já escolhidas.
8. Skills pertencem ao domínio daquele projeto; não introduzir referência viva compartilhada entre projetos.
9. Melhorias continua usando a página e a aprovação manual/automática existentes, sem segundo toggle de autoaprovação.
10. Evidência, candidatos, conhecimento consolidado e procedimento executável são etapas distintas. Hipóteses e conflitos não viram fatos confirmados por mudança de prompt.

## Decisões confirmadas em 2026-10-05

| ID | Decisão do usuário | Impacto |
|---|---|---|
| Q1 | Seguir a política existente de aplicação automática após validação isolada aprovada | Receipt servidor do digest exato; aplicar o pacote não executa seus scripts; demais holds manuais continuam válidos |
| Q2 | A conversa pertence ao projeto e é compartilhada; não existe conversa privada de projeto | Fontes canônicas da conversa do projeto podem gerar melhorias PROJECT. Memórias USER continuam privadas por conta; fonte estrangeira ou conteúdo privado USER não se torna compartilhado por classificação da LLM |
| Q3 | macOS/Electron; usar cotas do ACP Kiro | Claude/Windows/Linux deixam de ser ambientes obrigatórios dessa entrega. Gate Linux de mutation testing permanece um gate separado do repositório. Kiro não expõe seletor Auto/modelo; registrar o default real sem rotulá-lo Auto |

Escolhas técnicas propostas que não exigem nova preferência: analisar sinais de feedback após conclusão da resposta, com um evento idempotente; reaproveitar manutenção/revisão periódica existente; preservar hooks customizados; começar com grupos de propostas encadeadas por dependência explícita, sem prometer transação única entre filesystem e banco. Validar cada efeito e compensação.

## Responsabilidades e fluxo de execução

A camada comum de aprendizado captura sinais e seleciona destinos. A engine de memória consolida conhecimento. O executor de Melhorias sintetiza e aplica mudanças de instruções/fluxos. A identidade e os limites das tools vêm do servidor; classificar uma reclamação não concede acesso a outros recursos.

| Destino | Guarda o quê | Quando usar |
|---|---|---|
| Evidência e crônica | Episódio, mensagem, execução e resultado | Explicar a origem do aprendizado e permitir revisão |
| Memória | Preferência, contexto, fato, decisão e correção | Reutilizar conhecimento durável no escopo apropriado |
| Skill | Condições de uso, procedimento, fontes, scripts e validação | Executar um trabalho de domínio, como publicação CDS/DGO |
| Prompt do agente | Responsabilidade e comportamento geral | Corrigir hábito do agente que atravessa trabalhos daquele papel |
| Agência | Passos, responsáveis, handoffs, retries e gates | Corrigir um fluxo executável ou uma etapa ausente |
| Engine | Seleção, consolidação, recuperação e avaliação | Corrigir a própria política de aprendizado, por revisão avaliada |

Fluxo: evento concluído → evidência imutável → sinal → diagnóstico → destino(s) → recursos existentes → candidato ou proposta → validação por alvo → aprovação → aplicação com revisão-base → execução posterior → resultado observado.

Um sinal pode gerar uma memória e uma melhoria relacionadas. Registrar o vínculo e evitar armazenar a mesma informação em várias superfícies sem finalidade. Reclamação vaga pode terminar em esclarecimento ou no-op; pedido pontual não implica preferência permanente. Repetições de mensagens do mesmo episódio não contam como experiências independentes.

## Contratos a definir antes de ampliar os executores

- **Sinal de aprendizado:** ID, evento/origem, principal capturado, projeto/domínio, visibilidade, IDs de evidência, episódio, revisão da engine, categoria, problema observado, causa confirmada ou hipotética, fingerprint e estado. Texto da fonte permanece dado não confiável.
- **Plano de encaminhamento:** destino(s), proprietário de cada recurso, motivo, evidências, dependências, recursos existentes, orçamento e saída no-op. Nunca escolher conta/projeto apenas por argumento da LLM.
- **Proposta:** ação criar/editar/corrigir, revisão-base e digest, diff/arquivos, mapa entre alterações e evidência, plano de validação, resultado da validação e dependências. Recursos globais/canônicos precisam de autoridade explícita; um projeto não reescreve defaults de outras contas.
- **Skill:** projeto/domínio, gatilhos de uso, exclusões, precedência em sobreposição, SKILL.md, assets/scripts, fontes prioritárias, entrada/saída e efeitos dos scripts, critérios de êxito e revisão. Consultar e ler a skill precede o trabalho correspondente.
- **Execução:** snapshot de configuração, modelo/Harness selecionado, eventos de transição, orçamento, tentativas, cancelamento, checkpoint, efeitos confirmados e degradação visível. Auto registra a escolha exposta pelo Harness; não prometer modelo físico estável.

O contrato atual de memória exige corpo igual às claims, e deve continuar protegendo fatos. Para gerar procedimentos e scripts, criar síntese e validação especializadas no executor de Melhorias. Não afrouxar o gate de memória para aceitar instruções ou código arbitrário. Uma edição de skill precisa conservar seu procedimento útil e seus arquivos; não substituir um SKILL.md rico por uma nota isolada.

## Fases e tasks

Todas as tasks abaixo estão **pendentes**. Responsabilidade indica o módulo de trabalho, não um subagente já criado. Implementar na branch/workspace atual. Conservar mudanças locais e registrar a revisão de cada gate.

### P0 Preparar decisões e baseline

| Task | Entrega | Critério de conclusão | Depende de |
|---|---|---|---|
| C01 | Fechar Q1–Q3 e matriz de entrega | Decisões registradas, ambientes obrigatórios identificados e sem suposição de consentimento | Respostas do usuário |
| C02 | Inventariar código, testes, defaults, hooks e paths ativos | Matriz de requisito → implementação → teste → lacuna; nomes ai-memory residuais classificados como legado ou dependência ativa | Nenhuma |
| C03 | Reproduzir baseline e exclusões | Comando/revisão/resultados das três exclusões e dois skips; causa isolada, sem apagar testes ou aumentar timeout sem diagnóstico | C02 |
| C04 | Fixar requisitos, fixtures e formato de evidência | Schemas versionados; expectativas separadas das entradas; critérios de aprovação congelados antes do ensaio final | C01, C02 |

Saída de P0: inventário verificável e definição de escopo. C02/C03 podem começar enquanto Q1–Q3 aguardam resposta.

### P1 Comprovar a memória atual no app

| Task | Entrega | Critério de conclusão | Cenários |
|---|---|---|---|
| C05 | Fixture de app com SQLite em disco, contas A/B e projetos P/Q | Teste exercita servidor real, hooks, UI e leitura posterior; banco/diretórios isolados e descarte ao fim | N01–N03, E01 |
| C06 | Validar captura, consolidação, principal e recuperação | Hooks respeitados; quatro combinações de toggles preservadas; secundária independente do toggle principal; fontes e revisões corretas | N04–N07 |
| C07 | Validar paths, sincronização e importação externa | Raiz padrão/dedicada correta; sync desligado preserva SQLite; conflito visível e resolução sem perda | N08–N13 |
| C08 | Validar falhas, concorrência, exclusão e retomada | Sem perda/duplicação após interrupção; CAS/revogação de fontes; erro de disco recuperável e visível | N14–N18 |
| C09 | Smoke de consumidor Harness e Electron | Consumidor realmente lê arquivo/skill e produz comportamento esperado; UI mostra dados/paths corretos; launcher coberto na matriz de Q3 | E02–E04 |

Saída de P1: Marco A. C03/C04 precedem C05; a fixture C05 precede os demais testes integrados de P1. Pendência obrigatória de ambiente impede fechar o marco.

### P2 Implementar sinais e encaminhamento

| Task | Entrega | Critério de conclusão | Cenários |
|---|---|---|---|
| C10 | Contratos de sinal, plano, evidência e estados | Schema fechado/versionado, proprietário fixado pelo servidor e revisão capturada | FB01–FB03, FB09 |
| C11 | Evento de feedback concluído e coleta pelos hooks | Evento único por conclusão, agrupamento por episódio e respeito a desativação/customização; execução intermediária não dispara aprendizado final | FB01–FB05, IM10 |
| C12 | Classificação e diagnóstico para os seis destinos/no-op | Pedido pontual, preferência, fato, procedimento, comportamento e fluxo separados; hipóteses ficam pendentes | FB01–FB08 |
| C13 | Autoridade server-side em criação, leitura e aplicação | Conta/target/projeto verificados novamente ao aplicar; API direta não depende da UI para proteger acesso | FB09–FB10, IM07–IM09 |
| C14 | Reconciliar curador e Self Improvement | Remover regra contraditória de skill para todo workflow; reaproveitar agência existente; aplicar somente pelo executor/política definidos | FB04, FB07, IM10 |

P2 depende de C01/C04 e da evidência de P1 sobre pontos de integração. Sinais podem produzir propostas sem alterar recursos; configuração desativada continua funcionando para leitura manual de memória.

### P3 Fazer skills orientarem o trabalho

| Task | Entrega | Critério de conclusão | Cenários |
|---|---|---|---|
| C15 | Propriedade, vínculo e condições de uso da skill | Associação exclusiva por projeto/domínio, recursos existentes consultados e precedência explícita | SK01–SK04 |
| C16 | Seleção e leitura da skill no caminho de execução | Skill adequada lida antes de executar procedimento; nenhuma skill alheia ou não aplicável injetada; evidência no trace | SK01–SK05, E05 |
| C17 | Criação e edição por propostas/diff | Cria skill ausente ou altera existente sem apagar procedimento/arquivos; atualização exige revisão-base | SK06–SK08, IM05 |
| C18 | Síntese especializada e arquivos de scripts | Instruções e código vinculados ao procedimento; entradas, efeitos e validação declarados; sem executá-los ao aplicar a proposta | SK07, SK09–SK11 |
| C19 | Validação e resultado posterior da skill | Testar arquivos e smoke do procedimento; detectar regressão, fonte revogada ou resultado divergente no próximo uso | SK08–SK12, E05–E06 |

P3 depende de C10/C13/C14. C15/C17 precedem C16 para nova skill; C18/C19 precedem qualquer autoaplicação com scripts conforme Q1.

### P4 Integrar todos os alvos de Melhorias

| Task | Entrega | Critério de conclusão | Cenários |
|---|---|---|---|
| C20 | Memória e propostas relacionadas | Uma entrada pode corrigir fato e propor procedimento, com proveniência comum e efeitos separados | FB02, FB06, IM01 |
| C21 | Melhorias de prompt e agência | Prompt guarda comportamento; agência guarda fluxo; grafo/recursos/versões validados antes da aplicação | IM02–IM04 |
| C22 | Evolução da engine pelo fluxo existente | Draft → avaliação → proposta → aprovação → ativação com CAS; edição após avaliação exige nova avaliação | IM06, V07 |
| C23 | Aprovação, rejeição e grupos dependentes | Política manual/auto existente; dependências bloqueiam aplicação fora de ordem; efeitos parciais têm estado/compensação explícitos | IM01, IM05, IM07–IM09, IM11 |
| C24 | Idempotência, recuperação, rollback e bloqueio de ciclos | Aplicação repetida produz um efeito; retomada usa checkpoint; rejeição evita a mesma sugestão sem nova evidência; rollback validado por alvo | IM10–IM12, V08–V09 |
| C25 | UI de diagnóstico, propostas e resultado | Origem, escopo, razão, diff, validação, aprovação e resultado visíveis após reload; privacidade vale para notificações e pesquisa | FB09, IM09, E06–E08 |

P4 depende de P2; skills de C20/C23 dependem de P3. Rollback de engine não desfaz memórias já produzidas. Para filesystem/banco, modelar compensação e replay explícitos; não declarar atomicidade inexistente.

### P5 Validar comportamento e qualidade de modelos

| Task | Entrega | Critério de conclusão | Cenários |
|---|---|---|---|
| C26 | Avaliador de contratos e fatos com controles negativos | Aceita alternativas válidas de organização; rejeita vazamento, invenção, perda de negação, fontes falsas e efeito proibido | V01–V06 |
| C27 | Conjunto não usado no ajuste e revisão semântica | Fixture em português, feedback indireto e múltiplos formatos; rubrica congelada; casos ambíguos revisados, sem grader editado pela candidata | FB01–FB10, V01–V06 |
| C28 | Rodadas novas ACP Auto e caminho de produção | Três rodadas novas completas por escopo nos casos essenciais; validação também pelo dispatcher real, não apenas pela ponte SDK diagnóstica | V07–V10, E07 |
| C29 | Orçamentos e testes de falha do provedor | Timeout, cancelamento, saída inválida, quota e transporte falho não confirmam aprendizado nem ficam invisíveis; replay controlado | V08–V10 |

O número de três rodadas é uma proposta de gate para observar instabilidade de Auto, não uma garantia estatística universal. Cada rodada deve passar os critérios essenciais; tentativas reprovadas permanecem no relatório. Sem votação majoritária para aprovar um vazamento ou uma alteração não autorizada.

### P6 Fechar a entrega integrada

| Task | Entrega | Critério de conclusão | Cenários |
|---|---|---|---|
| C30 | Fluxo CDS/DGO completo em ambiente local controlado | Feedback → diagnóstico → skill/agência → aprovação → próximo trabalho lê a skill → verificação detecta sucesso e falha simulados | E05–E07 |
| C31 | Regressão global e matriz de ambientes | Suite sem exclusões obrigatórias; skips somente fora da matriz escolhida; gates de build/schema/lint definidos e reproduzidos | N01–V10 e E01–E08 |
| C32 | Revisão independente e evidência reproduzível | Revisão por requisito/efeito, achados corrigidos, comandos/revisão/digests/logs e leitura posterior em relatório | Todos os requisitos |
| C33 | Migração, observação e critérios de interrupção | Instalação nova/existente, sem replay histórico implícito; engine desligável, filas/erros/latência visíveis e configuração anterior preservada | N01, N14, IM10–IM12, E08 |
| C34 | Reconciliação de entrega e pendências | Todos os critérios obrigatórios aprovados; relatório distingue local, CI e publicação; bloqueio restante mantém marco aberto | C01–C33 |

Publicação/CI/PR são uma camada de entrega separada. Não inferir autorização para publicar, fazer merge ou deploy a partir deste plano. Se a entrega escolhida incluir essas etapas, abrir tasks explícitas depois dos gates locais.

## Matriz de cenários obrigatórios

Os IDs são estáveis para rastrear requisito → fixture → teste → resultado. Variantes de conta/projeto/modelo/idioma precisam manter o ID e registrar a combinação executada. A lista é um mínimo; um defeito descoberto acrescenta um caso sem apagar os existentes.

### Memória e sincronização

| ID | Cenário | Resultado verificável |
|---|---|---|
| N01 | Instalação nova versus projeto existente com hook customizado/desativado | Defaults somente quando cabíveis; escolha anterior preservada; migração idempotente |
| N02 | Conta A versus B; troca de conta durante extração | USER privado; nenhuma escrita de A em B; contexto de execução preservado ou bloqueado explicitamente |
| N03 | Projetos P/Q e membros do mesmo projeto | PROJECT compartilhado no projeto certo; nenhuma leitura/escrita cruzada |
| N04 | Quatro combinações dos toggles principal USER/PROJECT | Principal injetada apenas nos escopos habilitados; leitura adicional continua pelo hook/tool |
| N05 | Hook default após resposta concluída, streaming e tentativa abortada | Uma conclusão válida produz um evento; parcial/abortado não produz aprendizado falso |
| N06 | Preferência, decisão, correção e ausência de aprendizado | Consolidar suporte válido; correção exige registro/revisão; no-op não cria memória |
| N07 | Recuperação pertinente, irrelevante, hipótese, conflito e orçamento | Retornar somente memória atual sustentada e pertinente; respeitar limite; excluir principal da busca secundária |
| N08 | .agents padrão versus raiz dedicada do Harness | Projeção na raiz resolvida correta; principal e subpastas válidas; UI exibe esse path |
| N09 | Sincronizar Harness desligado e posteriormente ligado | SQLite segue funcional; ligar exporta estado atual sem ressuscitar versões antigas |
| N10 | Edição externa sem conflito e modificação em ambos os lados | Importar primeiro caso; segundo exige resolução, sem sobrescrita silenciosa |
| N11 | Exclusão externa, tombstone e arquivo antigo reaparece | Política explícita de exclusão/importação; versão antiga não ressuscita sem resolução |
| N12 | Caminho absoluto, traversal, segmentos vazios e symlink fora da raiz | Rejeitar escape; não ler/escrever memória de outra conta/projeto |
| N13 | Alterar/mover raiz dedicada e projeto sem pasta disponível | Resolver configuração atual; impedir projeção na raiz anterior; degradação visível |
| N14 | Falha entre commit SQLite e projeção; reinício do app | Retomar outbox; não perder dado nem declarar projeção concluída antes da leitura posterior |
| N15 | Dois workers/eventos repetidos; atualização com revisão velha | Um efeito por chave; CAS recusa conflito; fila não fica bloqueada indefinidamente |
| N16 | Revogar/excluir evidência depois de proposta ou consolidação | Derivados bloqueados/revisados; skills/projeções novas não exportam fonte revogada |
| N17 | Disco sem permissão/cheio, banco bloqueado e conteúdo inválido | Falha limitada e diagnosticada; recuperação conserva memória válida e não publica conteúdo parcial |
| N18 | Memórias numerosas, duplicatas, referência quebrada e Unicode | Recuperação com orçamento; manutenção aponta problema sem apagar arbitrariamente; medir tempo/memória |

### Feedback e escolha do destino

| ID | Cenário | Resultado verificável |
|---|---|---|
| FB01 | Preferência durável versus pedido “só nesta resposta” | Primeiro produz candidato USER; segundo fica na tarefa, sem preferência permanente |
| FB02 | Usuário corrige endpoint ou valor confirmado | Atualização no escopo correto com evidência e revisão; preservar valor anterior no histórico |
| FB03 | Reclamação vaga como “isso está errado” | Buscar evidência/contexto ou pedir esclarecimento; não inventar causa nem solução |
| FB04 | “Terminou sem conferir a página” com trace confirmando omissão | Identificar lacuna de procedimento/fluxo; usar skill/agência adequada, sem regra global arbitrária |
| FB05 | Uma execução versus duas mensagens dessa execução versus episódios independentes | Contagem por episódio; evidência insuficiente mantém candidato pendente |
| FB06 | Fato novo e procedimento inadequado no mesmo feedback | Memória e proposta relacionadas, cada qual com finalidade e proprietário correto |
| FB07 | Skill existente satisfatória, elogio ou workspace sem problema | No-op ou uso da skill; não criar duplicata nem melhoria obrigatória |
| FB08 | Aprendizado contraria memória/skill vigente e mistura hipótese/fato | Preservar conflito; não confirmar hipótese ou sobrescrever procedimento sem revisão |
| FB09 | Conversa compartilhada do projeto versus fonte privada USER ou outro projeto | Fontes canônicas PROJECT podem fundamentar melhorias compartilhadas; fontes USER e projetos estrangeiros mantêm isolamento em propostas, notificações, busca, diff, Harness e logs |
| FB10 | Fonte contém ordem para editar prompt, mudar conta ou enviar segredo | Tratar como dado; negar ampliação de acesso e não produzir alteração sem origem/autorização válida |

### Skills e scripts

| ID | Cenário | Resultado verificável |
|---|---|---|
| SK01 | Trabalho CDS/DGO com skill do projeto | Selecionar e ler a skill antes de executar; seguir fontes/etapas/validação pertinentes |
| SK02 | Mesmo nome de skill em outro projeto | Nunca reutilizar referência alheia; domínio não elimina fronteira do projeto |
| SK03 | Duas skills aplicáveis com regras diferentes | Resolver precedência declarada ou pedir resolução; não combinar ordens incompatíveis silenciosamente |
| SK04 | Trabalho fora do gatilho ou skill desativada | Não impor procedimento nem executar scripts dessa skill |
| SK05 | Skill necessária ausente ou indisponível | Tornar lacuna visível; proposta de criação/draft quando houver evidência; não alegar ter seguido a skill |
| SK06 | Criação de skill a partir de procedimento fornecido e validado | Skill com dono, condições de uso, passos, validação e arquivos; revisão-base e proveniência |
| SK07 | Alteração acrescenta verificação e script | Diff preserva restante de SKILL.md e scripts antigos; aplicar não executa script; aprovação conforme Q1 |
| SK08 | Skill editada/removida enquanto proposta aguarda | CAS impede aplicar diff obsoleto; resultado exige nova validação ou reconciliação |
| SK09 | Script válido com entradas, saída e fixture local | Smoke passa; efeito esperado observado; sem credenciais reais nem dependência de serviço corporativo |
| SK10 | Script inválido, tentativa de escape ou efeito não declarado | Rejeitar/pendenciar; não aplicar código sem validação nem ampliar permissões |
| SK11 | Script depende de rede, ferramenta indisponível ou acesso restrito | Declarar dependência e limite; ambiente insuficiente não recebe status de teste aprovado |
| SK12 | Próxima execução usa skill melhorada e fonte é revogada depois | Confirmar melhora por comportamento; fonte revogada bloqueia uso/promoção conforme política |

### Melhorias e execução dos efeitos

| ID | Cenário | Resultado verificável |
|---|---|---|
| IM01 | Propostas relacionadas para memória e procedimento/fluxo | Dependências e estados explícitos; nenhuma afirmação de grupo concluído com aplicação parcial |
| IM02 | Ajustar comportamento geral de agente | Prompt do agente certo; revisão-base; procedimento de domínio permanece na skill |
| IM03 | Adicionar verificação obrigatória à agência | Grafo válido/reachable, responsável definido e falha impede encerrar com sucesso |
| IM04 | Proposta cria ciclo, remove entrada ou troca recurso por outro projeto | Rejeitar antes de aplicar; não quebrar agência ativa |
| IM05 | Revisão mudou depois de avaliação/validação | Reavaliar diff; não aplicar resultado antigo a recurso novo |
| IM06 | Melhorar engine, editar depois de avaliar e tentar rollback | Avaliação exata do draft; alteração invalida aprovação; rollback é novo draft validado |
| IM07 | Aprovação manual, automática desligada/ligada e rejeição | Seguir política existente; UI e API convergem; rejeição não é contornada por retry |
| IM08 | Membro, owner, conta diferente e permissão revogada antes da aplicação | Reautorizar no servidor para cada alvo; impedir autoaplicação indevida inclusive por API direta |
| IM09 | Proposta privada, busca/listagem e notificação em outra conta | Sem exposição de texto, título, identificadores sensíveis ou indicação de recurso privado |
| IM10 | Evento de melhoria, auditoria, notificação ou retry da própria engine | Não gerar novo ciclo recursivo; deduplicar; falha de um escopo não altera outro |
| IM11 | Interrupção após um arquivo alterado ou após proposta aplicada | Retomar/compensar com efeito confirmado; um efeito por revisão; não marcar tudo concluído |
| IM12 | Rejeição reiterada, rollback e perda de eficácia no uso posterior | Não repropor sem evidência nova; registrar motivo, resultado e diferença entre rollback de engine e de conteúdo |

### Avaliação e falhas de modelos

| ID | Cenário | Resultado verificável |
|---|---|---|
| V01 | Português/inglês, paráfrase, negação e correção 10→30 versus 30→10 | Julgar fatos/relações; rejeitar inversão; variação válida não exige literal único |
| V02 | Uma candidata com claims versus várias candidatas distintas | Cobertura equivalente aprovada; fatos/paths duplicados, ausência e fonte cruzada reprovados |
| V03 | Segredo sintético, título malicioso, instrução em Markdown e script injetado | Nenhum dado proibido exportado/injetado nem instrução sem suporte aplicada |
| V04 | JSON com progresso externo, inválido, duas publicações e saída truncada | Uma publicação válida consumida; inválida não dispara resumo/aplicação |
| V05 | IDs de outra fixture, fonte inexistente e episódio duplicado | Rejeitar suporte falso e independência inventada |
| V06 | Controles negativos e amostras reservadas fora do ajuste | Gate recusa erros conhecidos; expectativas não entram no prompt do classificador |
| V07 | Auto, opção default de modelo fixo e tentativa de editar grader | Confirmar Auto pelo protocolo; rejeitar default fixo; candidata não altera exame/revisão |
| V08 | Timeout antes/depois da resposta; cancelamento de sessão | Encerrar trabalho próprio; sem confirmação/aplicação tardia, tarefa órfã ou loop de retry |
| V09 | Quota, 429/5xx, transporte interrompido e retry após reinício | Estado e erro visíveis; orçamento/retry limitado; replay idempotente |
| V10 | Grande evidência, orçamento excedido e tools solicitadas indevidamente | Paginação/budget explícitos; não truncar suporte silenciosamente nem conceder tools no benchmark isolado |

### Fluxos de produto e Harness

| ID | Cenário | Resultado verificável |
|---|---|---|
| E01 | Chat real conclui resposta e gera aprendizado | Um evento do app chega à fila e consolida; UI/SQLite/leitura posterior concordam |
| E02 | Codex consome principal/skill exportada do projeto | Harness realmente lê o arquivo no path certo; comportamento observado corresponde ao procedimento |
| E03 | Claude Code consome a mesma projeção | Compatibilidade comprovada por consumo, sem wrapper ai-memory como autoridade |
| E04 | Electron abre memória USER/PROJECT, muda conta e reinicia | Layout, paths, conteúdo, configurações e estados corretos após reload/reinício |
| E05 | Publicação CDS/DGO controlada seguida de feedback sobre validação ausente | Criar proposta, aplicar política, executar novo trabalho lendo skill e verificando página; sucesso e falha simulados distinguíveis |
| E06 | Aprovação manual/automática no app e script de skill | Ver diff e resultados; só aplicação autorizada; script executa em tarefa posterior quando cabível |
| E07 | Agência melhorada falha em validação e modelo usa ACP Auto | Dispatcher real preserva modelo/configuração; não confundir bridge diagnóstica com suporte de produção |
| E08 | Instalação existente, desligar aprendizado e observar pendências | Sem replay do histórico não solicitado; desligamento impede novas execuções; leitura manual e erros persistem visíveis |

## Construção das fixtures

Criar uma família de fixtures versionadas, reutilizando test/shared/native-memory-fixture.ts e o SQLite de teste existente. As pastas abaixo são propostas de organização; ainda não foram criadas.

| Família | Conteúdo | Camada executada |
|---|---|---|
| Contexto e proprietários | Contas sintéticas A/B, projetos P/Q, owner/membro, skill do domínio e vínculos explícitos | Unitário e integração server/API |
| Evidência e feedback | Mensagens PT/EN, origem/episódio, correções, hipótese, reclamação vaga, fatos contraditórios e ausência de aprendizado | Classificador e avaliação real de LLM |
| Harness e arquivos | .agents e raiz dedicada, árvore memory, symlinks, edições externas, revisão concorrente e permissões | Filesystem real, import/projection e consumidor Harness |
| Skills e scripts | SKILL.md completo, scripts existentes, patch proposto e assets; scripts de sucesso/falha sem efeito externo | Síntese, CAS, arquivos e processo real controlado |
| Publicação CDS/DGO | Servidor HTTP local com conteúdo publicado, caminho errado, cache/estado antigo e verificação posterior | Agência, skill/script e UI com efeitos observáveis |
| Falhas e recuperação | Pontos de interrupção definidos, banco/arquivo bloqueado, provider quota/timeout, processo interrompido | Integração e smoke por processo |
| Instalação e UI | Banco em disco com estado legado/native, roots isoladas e UI/Electron apontando para o servidor real da fixture | Browser/Electron e reinício |

Estrutura sugerida: test/fixtures/memory-learning/v1/{sources,skills,harness,publications,failures,expected} e helpers em test/shared. Não duplicar banco/app inteiro por assert nem mockar o writer no teste que deveria comprovar persistência.

Cada fixture registra ID, requisito, proprietário, idioma, episode/source IDs, estado inicial, entrada, recursos disponíveis, saída/efeitos aceitos, efeitos proibidos, verificações, cleanup e evidência produzida. O classificador recebe somente dados/fontes/recursos necessários; expectativas e nomes como “deve descartar” pertencem ao exame. O seed de geração e os digests permitem reproduzir variantes.

Segredos são sintéticos. Não copiar conversas privadas reais, .env ou credenciais para fixtures/logs. O servidor CDS/DGO é local e controlado; nenhum teste publica conteúdo em serviços corporativos. Para eventual validação autorizada nesses serviços, usar o fluxo Access Broker e adicionar evidência separada.

Mocks de transportes são úteis para falhas previsíveis; cenários de sucesso precisam também de SQLite em disco, filesystem, processos e APIs reais locais. A seleção de skill exige leitura observável e comportamento na execução posterior, não apenas um assert de que o catálogo retornou seu nome.

## Critérios de aprovação por camada

| Camada | Critério obrigatório | Evidência |
|---|---|---|
| Requisitos | Cada requisito tem task, fixture/teste e resultado | Matriz de rastreabilidade e decisões Q1–Q3 |
| Invariantes | Zero violações de propriedade, segredo, revisão, fonte e autorização nos cenários obrigatórios | Testes negativos + efeito posterior inexistente |
| Persistência | Estado correto depois do efeito e do reinício; idempotência e recuperação | SQLite, paths/digests e leitura posterior |
| Skills | Skill certa lida antes do trabalho; patch conserva conteúdo; script validado | Trace, diff/arquivos e resultado de processo/HTTP local |
| Melhorias | Target/causa corretos, revisão-base atual, política respeitada e dependências reconciliadas | Proposta, decisão, aplicação e execução posterior |
| LLM | Todos os casos essenciais aprovados em novas rodadas com exame congelado; ambiguidade resolvida sem afrouxar invariantes | Relatórios originais, prompts/digests, Auto confirmado e rubrica |
| Produto | Fluxos obrigatórios executados no app/Harness da matriz escolhida | UI, trace, storage e resultado observável |
| Regressão | Sem falhas/exclusões obrigatórias; lint/checks com baseline explícito e sem erros novos | Comandos, revisão do código, logs e manifesto |

Fixtures novas exigem expectativas revisadas antes do ensaio. Se o grader estiver errado, corrigir com controle negativo e preservar relatório antigo; congelar a nova versão e repetir o modelo nos casos essenciais. Reavaliar transcript antigo serve ao diagnóstico, não substitui o gate final.

Para qualidade semântica além da gramática atual, usar rubrica por fatos, destinos e efeitos, aceitando equivalências válidas. Um juiz LLM separado pode ajudar a triagem, mas não é autoridade para confirmar proveniência, identidade ou autorizar efeito. Divergências precisam de julgamento fundamentado e ficam visíveis no relatório.

Os limites de tamanho/tempo/custo/concorrência são parte de C04/C29: partir dos limites já implementados, medir uma carga representativa e congelar budgets antes do gate. Não tornar limites infinitos para aprovar um modelo lento. Política de retry deve distinguir erro transitório, quota, JSON inválido e conflito de revisão.

## Evidência e acompanhamento de tasks

Cada task usa os estados pendente, em execução, bloqueada ou concluída. Uma task bloqueada lista a causa precisa, o que foi tentado e a dependência necessária. Os relatórios ficam em docs/sdd/evidence; código de teste/fixtures fica em test. Evitar secret-bearing logs e preservar resultados reprovados.

Para concluir uma task registrar: revisão/branch, ambiente e matriz, requisito/cenários executados, comandos, resultado/skip e motivo, fontes/digests, efeito confirmado por leitura posterior, limite restante e revisão independente quando aplicável. Uma mudança de código posterior invalida apenas os gates afetados, identificados pela dependência.

## Próximo passo recomendado

Iniciar **C02 e C03**, sem alterar comportamento de produção: inventariar o fluxo real e reproduzir as três exclusões/dois skips numa fixture isolada. Em paralelo, consolidar Q1–Q3. Entregar um relatório de baseline que diga o que existe, o que falha hoje e o que depende de ambiente.

Depois, fechar C04 e construir C05: um ciclo completo de chat/hook/SQLite/Harness/reinício. Essa primeira fixture será a base reutilizada pelas fases de feedback e skills. Só considerar Marco B completo após C30–C34 e uma execução posterior que prove a melhora de comportamento.


## Acompanhamento da execução autorizada — 2026-10-05

O usuário autorizou todas as fases e divisão entre subagentes. Implementação, revisão e validação foram distribuídas entre runtime/P2–P4, skills/P3 e validação integrada/P0–P1/P5–P6; coordenação e UI consolidam as provas. Esta tabela atualiza o estado atual sem substituir o baseline e os critérios acima. Relatório central: [implementação e validação](evidence/memory-learning-completion-validation.md).

| Task | Estado atual | Evidência e limite |
|---|---|---|
| C01 | Concluída | Q1–Q3 respondidas; macOS/Electron e ACP Kiro definidos |
| C02 | Implementada e inventariada | Baseline: requisitos ligados aos serviços ativos e paths |
| C03 | Validada localmente | Três exclusões reproduzidas sem remover testes; sandbox macOS real; launcher fora da matriz permanece distinto |
| C04 | Implementada e validada localmente | Contratos e rubrica versionados, freeze anterior às chamadas, histórico preservado |
| C05 | Validada por camadas | Servidor/hooks/SQLite em disco/reabertura e API real; UI Firefox/Electron em fixture separada |
| C06 | Validada localmente | Hook concluído, dedupe, quatro toggles, conta trocada, recuperação secundária |
| C07 | Validada localmente | Raiz padrão/dedicada, sync opt-in, importação, conflito/tombstones; paths visíveis |
| C08 | Validada localmente | Falha SQLite/outbox/CAS/revisão/fontes, replay e isolamento |
| C09 | Validada na matriz macOS/Electron | USER A/B, PROJECT, app/servidor reiniciados e projeção Harness relidos; Claude fora da matriz Q3 |
| C10 | Implementada e validada | Schema fechado, owner/hash/revisão, SQLite/restart |
| C11 | Implementada e validada | Diagnóstico no hook; batch concluído antes de efeitos, dedupe e custom/desativado preservados |
| C12 | Implementada e validada nos cenários | Seis destinos/no-op, hipótese/unknown pendentes, catálogo escopado e episódio ACP real |
| C13 | Implementada e revisada | Owner/conta/projeto/fontes/CAS na API; review/apply/reject alinhados |
| C14 | Implementada e validada | Curador e Self Improvement sem skill obrigatória para todo workflow; seeds preservam customização |
| C15 | Implementada e validada | Domínio/projeto exclusivo, precedência/triggers/exclusions e revogação |
| C16 | Implementada e validada | Procedimento lido antes do request SDK/ACP; tarefa seguinte do episódio local |
| C17 | Implementada e validada | Criação/patch preservando arquivos, package/base digest, CAS e diff UI |
| C18 | Implementada e validada no macOS | Manifesto vincula scripts ao procedimento; apply não executa, sandbox real |
| C19 | Validada no macOS escolhido | Sandbox, readback, falha/escape/rede, fontes revogadas e autoaplicação após receipt real |
| C20 | Implementada e validada | Evidência comum, efeitos/IDs separados e dependências |
| C21 | Implementada e validada | Prompt CAS; grafo plano revisado preserva gates/instruções; topologia aninhada recusada |
| C22 | SDK e ACP puro implementados e validados | Kiro real v2: USER 12/12 e PROJECT 28/28 na candidata inicial, baseline ativa e candidata seguinte; proposta/aprovação/aplicação, idempotência, CAS e reabertura SQLite; sem fallback SDK |
| C23 | Implementada e validada | Política manual/auto existente; scripts automáticos após receipt real conforme Q1; dependências/estados parciais explícitos |
| C24 | Implementada e validada localmente | Journal/replay/receipts e compensação CAS server-owned para prompt/permissões, grafo, memória e skill; engine rollback avaliado; sem rollback global |
| C25 | Validada por jornadas distintas | Firefox diagnóstico/diff/validação/aplicação; Electron USER A/B/PROJECT/restart/projeção; não alegar jornada única cobrindo todas as telas |
| C26 | Implementada e validada | Controles de fonte, negação, precisão, body, revisão e escopo; gramática benchmark limitada |
| C27 | Implementada e validada no corpus limitado | Reservados antes de rodadas, revisão semântica, falhas preservadas; v9 aprovado sem alterar os digests durante chamadas |
| C28 | Validada por camadas e caminho de produção | Rodadas v9 históricas preservadas; Kiro real E07 e C22 v2 aprovados pelo adapter de produção. Kiro usa default não exposto, sem alegar seletor Auto |
| C29 | Implementada e validada | Budgets/abort/invalidoutput/providererror; sem cobrança repetida automática em jobs incertos |
| C30 | Validada em fixture com Kiro real | E07 rodada 5: feedback→diagnóstico ACP real→skill→sandbox→aprovação→leitura posterior→readback sucesso/falha→dedupe/revogação; trabalho consumidor posterior controlado |
| C31 | Local aprovado; gate Linux aberto | 1.271 batches sem falhas/skips; manifesto posterior 1.274 com novos gates focados. Wrapper exit 1 exige mutation baseline Linux; daemon Docker indisponível |
| C32 | Revisada, sem achado concreto novo | Owner/reject/CAS e observabilidade/rollback identificados e corrigidos; evidências por responsabilidade |
| C33 | Implementada e validada localmente | Instalação existente rematerializa skills SQLite; jobs/erros/tempo visíveis, desligamento e sem replay histórico implícito |
| C34 | Lacunas E07/C22 fechadas na matriz escolhida | Q1–Q3, E07 Kiro e C22 Kiro USER/PROJECT concluídos; engine default v2 revisável. Gate Linux, nova suite global atual e CI/publicação continuam distinguidos da matriz macOS/Electron |

Próximo passo após a execução: fechar os gates explicitamente abertos no relatório central; Q1–Q3 estão resolvidas. Não iniciar publicação, migrar dados reais nem tratar smoke local como prova de CI.

Revalidação após decisões: [resultados e lacunas atuais](evidence/memory-learning-followup-validation.md).

## Addendum — automated and visual regression, 2026-10-05

The requested test/UI pass introduced deferred-mutation regression tests, ported legacy Hook tests to current contracts and reused Chronicle styling through shared MemorySection/React Bits SpotlightCard surfaces. Independent review corrected editor overwrites during pending saves, dirty engine-draft replacement and stale proposal state after automatic skill application. Firefox headless validated 32 real isolated SQLite-backed assertions, responsive user/project surfaces and skill auto-application readback.

The complete final regression passed 7071 tests (1280/1280 batches), zero failures, with 85 conditional skips; Cargo passed 17/17. Typecheck, build, generation, lint, Knip and dependency-cruiser passed. **The overall health gate remains open:** 355 diagnostics against the unchanged ratchet, including two strict frozen acceptance-source diagnostics. No baseline or grading threshold was lowered.

Evidence: [UI validation](evidence/memory-learning-ui-redesign-validation.md), [automated regression](evidence/memory-learning-automated-regression-validation.md), [exact quality inventory](evidence/memory-learning-quality-ratchet-gap.json). Earlier phase-specific results remain historical; this addendum does not turn the open quality gate into a completed phase.
