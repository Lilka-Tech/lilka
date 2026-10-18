# Plano de implementação das pendências da auditoria desktop

Data de referência: 17 de outubro de 2026. Escopo: correções, requisitos e melhorias ainda abertos nos registros desta sessão de QA. Este é um plano; não inicia implementação, alteração de configuração ou publicação.

As correções já registradas com reteste não são tarefas deste backlog. Office nativo e sua migração para Drive/Microsoft 365 Online permanecem adiados. Apple experimental, nome do app e remoção de arquivamento de chats/tarefas não devem ser reabertos. Nenhuma tarefa pode restaurar esses recursos por dependência acidental.

## Como usar o plano

Cada ID representa uma entrega com contrato, critérios de aceite, testes novos e validação de QA. Agrupamentos por domínio não autorizam misturar alterações independentes no mesmo patch. Caminhos são relativos à raiz do repositório e indicam pontos de entrada reais; confirmar callers e estado atual antes de editar. A referência é o workspace incluindo as alterações locais da sessão, não apenas o último commit.

Tipos: **C** = problema confirmado ainda aberto; **I** = investigação/revalidação necessária antes de escolher patch; **R** = requisito explícito do usuário ainda não implementado; **O** = oportunidade de produto, com gate de disponibilidade; **V** = lacuna de validação, sem defeito funcional presumido. P1 prioriza bloqueio/integridade/controle; P2 prioriza recuperação/coerência; P3 prioriza clareza e consistência. Tipo não substitui o critério de aceite.

Uma task I ou V não pode ser encerrada como correção funcional apenas com diagnóstico, toggle, ACK, resposta textual de modelo ou HTTP 200. Resultado não reproduzido deve ser registrado como tal; não gerar patch para uma causa que outra correção já eliminou. Estado bloqueado por pré-requisito permanece explícito.

## Fontes e rastreabilidade

- [Harness e execução](evidence/desktop-real-ux-audit-20261017/harness-findings.md).
- [Hooks, contexto e memória](evidence/desktop-real-ux-audit-20261017/hooks-learning-findings.md).
- [Browser e integrações](evidence/desktop-real-ux-audit-20261017/browser-marketplace-findings.md).
- [Desktop e usabilidade](evidence/desktop-real-ux-audit-20261017/desktop-shell-findings.md).
- [Requisitos posteriores e decisões](evidence/desktop-real-ux-audit-20261017/user-followup-findings.md).

Os IDs de origem permanecem em cada task. H-F06/HL-04, H-F07/HL-07 e HL-02/HL-10 foram consolidados por causa. BROWSER-04 e HL-17 são tratados no mesmo contrato de resultado sem afirmar que toda implementação interna tenha causa idêntica. H-F05/HL-01 entra somente pela recuperação de projetos legados; a criação nova já corrigida não é refeita. H-F02 é gate pós-correção de escopo, não nova task de auto-link por suposição.

## Fases e dependências de entrega

| Fase | Escopo | Condição de saída |
| --- | --- | --- |
| 0 — contratos e reprodução | RUN-01; decisões de CFG-04, RUN-02, AUT-01, EVT-01, MEM-01 e BR-03; reproduzir KNO-01 e DEV-02 no runtime atual | Causa/contrato e baseline escritos por task; matriz de suporte, autoridade e decisão técnica claras; nenhuma proteção reduzida para desbloquear teste. |
| 1 — integridade e bloqueios | BR-01, PKG-01, KNO-01; EVT-01; CFG-01/02/04; RUN-02/03; AUT-01; MEM-01 | Fluxos prioritários executam ou ficam indisponíveis de forma correta e explícita; credenciais, dados, permissões e cancelamento preservados; testes negativos e smoke real dos caminhos suportados aprovados. |
| 2 — rastreabilidade e contexto | EVT-02/03/04/05; AUT-02/03/04/05; CTX-01/02/03; RUN-04; MEM-02 | UI, journal e runtime concordam; automações inspecionáveis; contexto sem instruções de papel contraditórias; scheduler/compaction com estado e proveniência. |
| 3 — desktop e integração | DSK-01/02/03/04; DEV-01/02/03; CLD-01; BR-02/03; PKG-02/03/04; CFG-03; QUA-01/02 | Erros recuperáveis, controles acessíveis e consistência visual/linguística; capacidades do dispositivo são observadas, não presumidas; nenhuma ativação silenciosa. |
| 4 — aceitação integrada | CLD-02 e regressão cruzada das entregas anteriores | Evidência por build instalado, fluxo real e camadas de servidor/worker quando aplicável; gates bloqueados não são convertidos em PASS; configuração QA restaurada. |

As fases expressam dependências, não uma fila estritamente serial. BR-01/PKG-01/KNO-01 podem ocorrer em paralelo com ownership de arquivos claro. DEV-01 pode antecipar a fase 3 para liberar DEV-02/03. AUT-01 não autoriza migrar dados de usuário em massa. EVT-01 é uma única implementação compartilhada por tools, hooks, Computer Use e inspeção; não criar wrappers concorrentes para corrigir o mesmo resultado.

## Regras técnicas e de QA para todas as tasks

1. Preservar credenciais locais, principal autenticado, limites de projeto/tenant e identidade dos agentes nativos. Não serializar tokens, cookies, keys ou histórico pessoal em artefatos. Novos parâmetros/rotas/tools devem derivar autoridade do contexto confiável, nunca de campos ocultos enviados pelo modelo.
2. UI, schema, router/usecase, tool discovery e executor devem compartilhar o mesmo contrato. Se uma task criar operação configurável por agente, incluir tool correspondente no mecanismo nativo existente, com os mesmos guards e testes; não expor um bypass de administração nem duplicar armazenamento de secrets.
3. Criar fixtures sintéticas dedicadas. Testes locais e fixtures DEV devem permitir reproduzir o caso sem dados pessoais, compra de plano ou conexão externa nova. Usar Access Broker para serviços externos. Configurações OS, captura e autenticação real seguem autorização específica do ambiente; não autoampliar permissões para obter PASS.
4. Antes de fechar, executar testes focados e regressão dos contratos afetados, typecheck e builds pertinentes. Adicionar testes que falham no comportamento antigo e passam na correção; evitar testes que apenas procuram strings na fonte. Manter manifestos de testes quando adicionar/remover arquivos.
5. Playwright headless valida DOM, layout, hit-testing e contratos web. Recursos de Electron, IPC, file://, porta dinâmica, AX nativa, guest partition, processos e prompts precisam de smoke no desktop empacotado correspondente. Headless isolado não prova esses caminhos.
6. Registrar comando exato, resultado, versão/SHA e fingerprint do pacote testado, fixture, IDs de execução e antes/depois. Separar código/teste local, UI, runtime, API, fila e worker. Rebuild/restart faz parte do aceite de bug observado no app instalado, sem trocar credenciais/perfil.
7. Cleanup: hooks/triggers QA OFF, cron pausado, MCP desconectado e grants temporários retirados; restaurar tema/idioma/workspace. Preservar dados que não tenham remoção autorizada. Não arquivar chats/tarefas como cleanup: esse recurso foi retirado.
8. Medir desempenho durante os fluxos alterados: baseline ociosa e ciclos reproduzíveis de abrir/fechar, com CPU/RSS/heap por processo quando disponíveis. Comparar a mesma build/máquina e registrar variação; a amostra anterior de RSS não prova leak e não autoriza uma task de otimização especulativa. Se surgir regressão reproduzível, abrir item causal separado com orçamento mensurável.

## Índice das entregas

| Task | Tipo | Prioridade | Entrega | Dependências principais |
| --- | --- | --- | --- | --- |
| CFG-01 | C | P1 | Prontidão do executor e diagnóstico sem efeitos de configuração | Contrato da matriz de compatibilidade definido na fase 0 (compartilhado com CFG-04) |
| CFG-02 | R | P1 | Editar Lilka Free e ACP sem repetir onboarding | CFG-01; contratos atuais de OAuth e armazenamento de secrets |
| CFG-03 | C | P3 | Busca e mapeamento ACP com escopo visível | Nenhuma |
| CFG-04 | I | P1 | Subagents compatíveis e limites reais das capacidades ACP | Contrato da matriz na fase 0; integrar recuperação de configuração com CFG-01, sem dependência circular |
| RUN-01 | I | P1 | Disponibilização imediata de agente criado ou importado | Nenhuma |
| RUN-02 | C | P1 | Executar sem Git quando o workspace direto for suficiente | Política de workspace definida na fase 0 |
| RUN-03 | C | P1 | Interromper agência e seus filhos pelo Work | EVT-01 e contrato de cancelamento existente; integrar regressão de replay com EVT-02 na fase 2 |
| RUN-04 | C | P2 | Atualizar catálogo e abrir worktree produzido pela agência | Eventos persistidos do workspace; EVT-02 para assinaturas/replay |
| EVT-01 | C | P1 | Unificar resultado efetivo da tool e elegibilidade de erro | Definir envelope e taxonomia de resultado na fase 0 |
| EVT-02 | C | P2 | Mesclar replay e eventos live sem duplicar nem inventar erros | EVT-01 para semântica comum de falha |
| EVT-03 | C | P2 | Terminalizar e correlacionar traces em falha anterior à geração | EVT-01 |
| EVT-04 | C | P2 | Inspecionar hooks no Work e apresentar a causa correta | EVT-01 e EVT-03 |
| EVT-05 | C | P2 | Usage distingue consumo desconhecido de zero observado | CFG-01 e envelope de metadados da execução; QUA-01 |
| AUT-01 | C | P1 | Recuperar projeto legado sem atribuir titularidade por suposição | Política de prova de titularidade na fase 0 |
| AUT-02 | C | P2 | Alinhar referências elegíveis e impedir recursão detectável | EVT-01/EVT-04 para diagnóstico; autoridade de escopo existente |
| AUT-03 | C | P2 | Criar skill com script e manifesto de forma estruturada | Schema/catálogo existente; PKG-01 para vínculos estáveis |
| AUT-04 | C | P2 | Anunciar e selecionar somente destinos de cron suportados | Verificar contrato atual de destino antes de ampliar formulário |
| AUT-05 | C | P2 | Expor próxima ocorrência e última execução do scheduler | AUT-04; EVT-02 para correlação de execução |
| CTX-01 | C | P2 | Separar papel do filho e objetivo original na subagência | EVT-02/EVT-04 para proveniência observável |
| CTX-02 | C | P3 | Descrever defaults e herança de injeção conforme estado efetivo | CFG-01; contratos de configuração de agente |
| CTX-03 | C | P2 | Informar elegibilidade e resultado real da compressão | EVT-03/EVT-04 para rastreabilidade |
| MEM-01 | C | P1 | Configurar curador de Crônicas no principal correto | CFG-01/CFG-04; definição de binding por principal |
| MEM-02 | C | P3 | Atribuir histórico por projeto com consentimento e prévia claros | Guards de consentimento/escopo existentes; não depende de habilitar Crônicas |
| BR-01 | C | P1 | Validar refs de snapshot e escrita somente em alvo editável | Nenhuma |
| BR-02 | C | P2 | Garantir contraste padrão do guest | Nenhuma |
| BR-03 | O | P2 | Expor disponibilidade e ativação consciente de WebMCP | BR-01; decisão de opção pública e suporte efetivo do runtime |
| PKG-01 | C | P1 | Manter binding de plugin íntegro ao editar capacidades | Autoridade de permissões existente; coordenação com CFG-04 sem bloquear integridade do binding |
| PKG-02 | C | P2 | Instalar skill com destino e próximo passo claros | PKG-01 |
| PKG-03 | C | P2 | Exibir metadados e disponibilidade verificáveis no catálogo | Contrato API/cliente de catálogo |
| PKG-04 | C | P2 | Explicar allowlist MCP e erros no campo correto | Nenhuma |
| KNO-01 | C | P1 | Corrigir upload gerenciado e concluir ingestão com integridade | Nenhuma |
| DSK-01 | C | P2 | Salvar documento avulso com destino explícito | Nenhuma |
| DSK-02 | C | P2 | Corrigir geometria do painel e toolbar de imagem | Nenhuma |
| DSK-03 | C | P2 | Anunciar erros e usar nomes acessíveis da ação correta | Nenhuma |
| DSK-04 | C | P2 | Tornar a saída do terminal acessível | Nenhuma |
| DEV-01 | C | P2 | Consultar permissões reais do dispositivo sem pedir acesso | Nenhuma |
| DEV-02 | I | P1 | Diagnosticar e recuperar falha de leitura de acessibilidade | DEV-01 e EVT-01 |
| DEV-03 | C | P2 | Diagnosticar ausência de fontes e recuperar gravação | DEV-01 |
| CLD-01 | C | P2 | Distinguir planos, secrets locais e pré-requisitos remotos | Nenhuma |
| CLD-02 | V | P2 | Validar cadeia cloud a partir do desktop em fixture autorizada | CLD-01; organização/projeto/role/entitlement DEV autorizados |
| QUA-01 | C | P3 | Localizar mensagens e metadados nativos de forma consistente | EVT-01 para códigos e erros estruturados |
| QUA-02 | C | P2 | Distinguir falha de transporte e dependência de transcrição | Nenhuma |

## Domínio 1 Configuração de execução e provedores

### CFG-01 Prontidão do executor e diagnóstico sem efeitos de configuração

**Classificação:** C · P1. **Dependências de entrada:** Contrato da matriz de compatibilidade definido na fase 0 (compartilhado com CFG-04).

**Origem:** H-F01, PROVIDER-01 e PROVIDER-02. A ausência de configuração utilizável e a apresentação de templates como prontos permanecem abertas.

**Detalhamento técnico:** reutilizar o resolvedor efetivo de runtime/fallback do servidor, `src/server/lilka/messages/domain/services/free-resource-readiness.service.ts`, `src/server/lilka/free-setup/inbound/routers/free-setup.router.ts`, `free-setup-orchestrator.service.ts`, `src/client/lilka/features/console/views/AiView/LilkaFreeWizard.tsx`, `src/client/lilka/features/console/views/SettingsView/tabs/ProvidersTab.tsx` e o composer. Retornar diagnóstico tipado que diferencie template, configurado, autenticado, testado e disponível, com origem e atualidade. Não inferir indisponibilidade somente de modelId vazio: ACP e fallbacks válidos contam. Separar consulta de comandos que instalam, autenticam ou alteram defaults. Servidor revalida no início da geração para tratar mudança concorrente; UI preserva mensagem e anexos ao orientar configuração. Health não deve gerar chamada paga implicitamente.

**Critérios de aceite:** agente sem executor recebe diagnóstico antes de iniciar geração; template com placeholder não aparece pronto; ACP funcional e fallback válido não são bloqueados; abrir diagnóstico não instala/conecta outros recursos nem altera defaults; configuração salva atualiza o estado sem restart; nenhum segredo é retornado; indisponibilidade descoberta no servidor preserva rascunho e explica recuperação.

**Testes a adicionar:** tabela de casos modelo direto/fallback/ACP, auth expirada, template e serviço offline; integração pré-voo versus início com mudança concorrente; spies comprovando zero install/login/write no diagnóstico; DOM de loading/stale/error e preservação do draft. Estender suítes existentes, sem duplicar casos equivalentes.

**Validação de QA:** projeto sintético sem runtime → tentar enviar → seguir ação contextual → configurar executor QA autorizado → reenviar e obter resposta real. Conferir que a tentativa anterior não criou geração fantasma. Repetir com Cursor já funcional e confirmar ausência de alterações em outras conexões.

### CFG-02 Editar Lilka Free e ACP sem repetir onboarding

**Classificação:** R · P1. **Dependências de entrada:** CFG-01; contratos atuais de OAuth e armazenamento de secrets.

**Origem/prioridade:** requisito explícito em user-followup-findings, P1/produto; não é reprodução independente de defeito.

**Detalhamento técnico:** wizard/routers/services de CFG-01, `src/client/lilka/features/console/views/AcpView/AcpEditorPanel.tsx`, `AcpConnectionChip.tsx` e persistência de credenciais já existente. Definir estado concluído persistido e derivado da configuração válida, sem depender de sessão React. Após conclusão substituir setup por Editar/Manter. Oferecer edição de API key aplicável e substituição de conexão ACP tanto no Lilka Free quanto no ACP direto. Tratar edição como draft: cancelar não escreve; substituir→validar→promover mantém conexão funcional anterior até sucesso. Não devolver chave existente em texto; input substituição vazio e estado secret-present mascarado. Em OAuth, manter callback state/PKCE e vínculo de identidade próprios, invalidando candidato falho sem destruir sessão válida. Não criar novo mecanismo paralelo de armazenamento de secrets.

**Critérios de aceite:** (1) setup some após sucesso e reabrir app; (2) edição aparece nos dois fluxos; (3) chave/conexão substituída só vira efetiva após validação; (4) cancelar, erro e timeout preservam configuração funcional; (5) chave nunca aparece em UI/log/artefato; (6) concorrência/retorno de callback antigo não sobrescreve configuração mais nova; (7) usuário sabe qual backend está ativo após troca.

**Testes a adicionar:** máquina de estado onboarding/concluído/edição; transação promoção/rollback com credenciais sintéticas; cancelamento, retry idempotente, erro de autenticação, app restart durante draft e callback stale; testes DOM de ações presentes/ausentes; contratos de redaction e ACP direto versus Lilka Free.

**Validação de QA:** usar conta/credencial QA dedicada quando disponível, nunca trocar segredo pessoal para satisfazer teste. Concluir wizard, reabrir, editar/cancelar; tentar chave sintética inválida e confirmar conexão anterior funcional; substituir conexão QA válida e executar prompt com backend esperado; verificar retorno ao estado funcional original. Se não existir credencial QA substituível, demonstrar preservação com fixture do adaptador e marcar a troca real como bloqueio explícito, sem declarar E2E.


### CFG-03 Busca e mapeamento ACP com escopo visível

**Classificação:** C · P3. **Dependências de entrada:** Nenhuma.

**Origem/prioridade:** ACP-01, P3.

**Detalhamento técnico:** `src/client/lilka/features/console/views/AcpView/AcpView.tsx`, `AcpCatalogGrid.tsx`, `AcpRegistryBindingsManager.tsx`. Filtrar ou colapsar mapeamento conforme busca, priorizar instalados e marcar indisponíveis; não apagar mappings ocultos. Rótulo deve explicar escopo do filtro. Manutenção de conexão pertence CFG-02.

**Critérios de aceite:** busca sem resultados não mantém registry inteiro como configuração relevante; limpar busca restaura lista e seleção; instalado disponível é distinguível de registry não instalado; teclado/leitor de tela alcançam filtro e resultado vazio.

**Testes a adicionar:** DOM busca sem match, acentos/case, limpar, instalado/não instalado, mapping existente não visível mas preservado; navegação por teclado.

**Validação de QA:** buscar marcador inexistente, Cursor e item não instalado; limpar; confirmar mappings inalterados e conexão Cursor intacta.


### CFG-04 Subagents compatíveis e limites reais das capacidades ACP

**Classificação:** I · P1. **Dependências de entrada:** Contrato da matriz na fase 0; integrar recuperação de configuração com CFG-01, sem dependência circular.

**Origem:** H-F12, HL-16.
**Detalhamento técnico:** mapear matriz explícita executor pai/filho e recursos necessários. Revisar `src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts`, `ai.adapter.ts`, `subagent-executor.adapter.ts`, `cognitive-child-stream.ts` e `src/server/lilka/messages/domain/services/subagent-discovery.helper.ts`. Não remover guard de childRuntimeModel nem anunciar spawn funcional só por schema descoberto. Decisão de produto/arquitetura: implementar caminho ACP→filho suportado com discovery/contexto/cancelamento/resultados, OU manter incompatibilidade explícita e impedir grants inexequíveis com indicação de executor suportado. Registrar essa decisão antes da implementação. Diferenciar tools Lilka de tools próprias ACP; investigar protocolo/configuração do provider para restrição real, sem prometer sandbox que Lilka não controla.
**Critérios de aceite:** opções oferecidas correspondem à compatibilidade real; ausência de discovery retorna erro específico antes do dispatch; UI distingue origem e limite dos grants. Se suporte for implementado: pelo menos dois filhos reais, isolamento de projeto, retorno, erro e cancelamento ligados ao pai. Se não: seleção/bloqueio e alternativa válidos, sem sucesso simulado.
**Testes a adicionar:** matriz table-driven, contrato de capability discovery, integração pai/filhos com fixture determinística, cancelamento/timeout, projeto estrangeiro e permissões.

**Validação de QA:** real usando executor disponível, verificando IDs filhos e resultados independentes, não send_task como substituto.

**Gate de encerramento:** registrar a matriz por backend e uma decisão explícita de suporte. Bloquear uma capacidade incompatível encerra a correção de apresentação, mas não comprova nem encerra a implementação de subagents nesse backend. Para declarar execução suportada, comprovar equipe real, IDs pai/filhos, resultados independentes e encerramento; fixture determinística valida o contrato, e smoke LLM real valida a integração. Não converter uma engine ACP em modelId nativo nem usar Apple como alternativa. Se ACP ficar intencionalmente não suportado, registrar essa fronteira de produto e manter a expansão fora do que foi declarado entregue.


## Domínio 2 Agentes agências e workspaces

### RUN-01 Disponibilização imediata de agente criado ou importado

**Classificação:** I · P1. **Dependências de entrada:** Nenhuma.

**Origem:** H-F02, distinto de HL-15 já corrigido.
**Gate diagnóstico:** repetir criação/importação após correção atual de scope. Capturar imediatamente metadados de escopo/vínculo e queries antes de usar agente em agência. `src/server/lilka/agents/domain/use-cases/create-agent.use-case.ts` já cria vínculo; não implementar outro auto-link sem evidência.
**Detalhamento técnico condicionado:** se vínculo correto e lista stale, invalidar contexto ativo e linkedAgents após criação/importação no `src/client/lilka/features/console/views/AgentsView/NewAgentDialog.tsx`, com query key por projeto e sem sobrescrever seleção concorrente. Se não reproduzir, registrar resultado e encerrar como corrigido por mudança existente. Se vínculo faltar, corrigir apenas caminho causador com transação/idempotência.
**Critérios de aceite:** novo agente do projeto aparece no chat e Resources após sucesso sem etapa artificial; não aparece em projeto estrangeiro; criar agente global não o associa arbitrariamente. Nenhuma correção dupla de scope.
**Testes a adicionar:** integração criação/importação→vínculo; teste de cache do diálogo→seletor.

**Validação de QA:** repetir em dois projetos e após reload, sem workaround de agência.

### RUN-02 Executar sem Git quando o workspace direto for suficiente

**Classificação:** C · P1. **Dependências de entrada:** Política de workspace definida na fase 0.

**Origem:** H-F03. Uma agência textual sem worktree falhou somente após Run com exigência de Git.

**Detalhamento técnico:** rastrear início de tarefa e `src/server/lilka/worktrees/domain/services/worktree.service.ts`, `AgencyTaskCreateForm` e resolução de workspace. Direção recomendada: sem Separate worktree e sem operação que dependa de Git, executar no workspace direto; para worktree ou tool dependente de Git, validar requisito antes do envio e indicar o motivo. A configuração de agência não pode criar Git, branch ou commit silenciosamente. Reutilizar o contrato moderno de workspaceSelection, não reintroduzir colunas legadas como fonte de verdade.

**Critérios de aceite:** tarefa textual em pasta válida sem Git executa pelo caminho direto, ou o pré-requisito específico do modo escolhido é informado antes de Run; Separate worktree só é aceito com repositório/base válidos; nenhuma tarefa fica running após falha de preparação; caminhos e seleção de outro projeto são negados. A política escolhida deve ficar documentada, sem texto que anuncie execução sem Git se o servidor ainda a proíbe.

**Testes a adicionar:** integração pasta sem Git + modo direto, Git + modo direto, worktree com base inválida, falha de preparação e tentativa cross-project; DOM de pré-voo e recuperação mantendo entrada. Verificar ausência de chamadas git init no caminho textual.

**Validação de QA:** duas pastas sintéticas, uma sem Git e outra com commit inicial. Executar agência textual em ambas, depois worktree na segunda; confirmar local efetivo e estados terminais. Não inicializar repositórios pessoais para contornar o erro.

### RUN-03 Interromper agência e seus filhos pelo Work

**Classificação:** C · P1. **Dependências de entrada:** EVT-01 e contrato de cancelamento existente; integrar regressão de replay com EVT-02 na fase 2.

**Origem:** H-F14; botões Archive removidos não solucionam ausência de Stop.
**Detalhamento técnico:** integrar cancelamento em `src/client/lilka/features/projects/components/AgencyTaskHistoryModal/AgencyTaskHistoryModal.tsx` e monitor Work ao contrato `src/server/lilka/tasks/domain/use-cases/cancel-task.use-case.ts`; primeiro comprovar propagação até geração, branches, subagências e worker cloud. Adotar estados requested/cancelling/cancelled com tratamento de corrida com completed, autorização por projeto e operação idempotente. Cancelar não exclui histórico nem substitui por mudança manual de coluna.
**Critérios de aceite:** tarefa ativa oferece Stop com nome acessível; clique solicita cancelamento real; todos filhos ativos encerram/recebem sinal; nenhum novo branch inicia após aceite; estado final deriva do servidor e mantém resultados parciais. Repetição e conclusão simultânea são seguras.
**Testes a adicionar:** unitário state machine; integração árvore linear/paralela/subagência, corrida e autorização; componente de estados.

**Validação de QA:** usar fixture longa interruptível, Stop, observar terminais e ausência de novos efeitos, reabrir histórico; cloud somente em ambiente QA autorizado.

**Compatibilidade:** normalizar a apresentação de cancelled versus ignored/skipped a partir do contrato do servidor, sem regravar histórico por heurística. Uma saída com rótulo cancelado e chamada send_task não substitui a prova de interrupção. Preservar worktrees e alterações do usuário; cancelamento não equivale a apagar arquivos.

### RUN-04 Atualizar catálogo e abrir worktree produzido pela agência

**Classificação:** C · P2. **Dependências de entrada:** Eventos persistidos do workspace; EVT-02 para assinaturas/replay.

**Origem:** SHELL-13.

**Detalhamento técnico:** `src/client/lilka/features/projects/components/ProjectWorktreeSwitcher.tsx` e `src/client/lilka/features/projects/views/AgencyTasksPanel.tsx`: propagar criação/persistência de workspace pelo mecanismo de atualização já usado pelo Work; invalidar listProjectWorktrees por projeto após evento confirmado, inclusive criação assíncrona de agência. Não presumir que o onSuccess da troca manual cobre criação via tarefa. Considerar ação Open workspace na tarefa com workspace persistido; só habilitar após confirmação. Resposta fora de ordem de outro projeto não deve substituir catálogo ativo.

**Critérios de aceite:** tarefa Separate worktree concluída aparece sem Cmd+R, com branch/caminho corretos; abertura seleciona seu workspace; retorno ao principal funciona; tarefa falha antes de persistência não gera opção fantasma.

**Testes a adicionar:** query cache/evento workspace.persisted, eventos duplicados e fora de ordem; integração tarefa→workspace persistido→listagem; UI de duas tarefas concorrentes e troca de projeto.

**Validação de QA:** repositório Git sintético com commit inicial; executar agência simples em worktree separado, observar seletor antes/depois sem reload, abrir arquivo marcador e voltar ao principal. Preservar fixture; não publicar branch.

## Domínio 3 Resultados eventos e observabilidade

### EVT-01 Unificar resultado efetivo da tool e elegibilidade de erro

**Classificação:** C · P1. **Dependências de entrada:** Definir envelope e taxonomia de resultado na fase 0.

**Origem:** BROWSER-04 e HL-17. ACK ACP foi apresentado como sucesso, embora a execução real falhasse; nesse caso o hook On tool error não executou.

**Detalhamento técnico:** revisar `src/server/lilka/tools/application/services/tool-hook-lifecycle.service.ts`, discovery/execute_tool, `work-browser-stream-journal.context.ts`, fluxo ACP, `ToolPayloadInspector.tsx`, `ToolErrorControls.tsx` e `ConversationActivity.tsx`. Preservar separadamente callId/correlationId, ACK/transporte, resultado de execução, código/erro, cancelamento e resultado de domínio esperado. O envelope deve atravessar proxy e executor interno sem substituir payload por success:true genérico. Definir quais falhas disparam tool_calling_error e impedir disparo duplicado por wrapper+tool. Redigir antes de persistir/exibir, limitar payload com indicação de truncamento e não depender da prosa do modelo para classificar uma chamada.

**Critérios de aceite:** script exit7 aparece como falha de execução com código/motivo; retorno útil de sucesso fica consultável; timeout/cancelamento são próprios; journal, UI, LLM e hook concordam com a taxonomia publicada; o evento error ocorre exatamente segundo esse contrato, inclusive no caminho descoberto; falha de negócio prevista não é convertida indiscriminadamente em exception. ACK recebido nunca basta para indicar execução bem-sucedida. Nenhum segredo é persistido no diagnóstico.

**Testes a adicionar:** integração ACP stub ACKsuccess+execerror e ACKsuccess+data; success:false, exception, timeout, cancelamento, falha do próprio hook, resultado fora de ordem/duplicado e proxy aninhado; redaction antes do armazenamento; DOM de erro/resultado/truncamento. Exigir exatamente um evento de falha elegível por callId.

**Validação de QA:** skill marker/fail e browser com erro controlado, usando tools reais via Cursor. Comparar detalhe de atividade, retorno ao modelo, journal e eventos do hook; sucesso deve mostrar o marcador, falha deve mostrar o motivo. Não reutilizar o defeito de projeto ativo já corrigido como condição necessária ao teste.

### EVT-02 Mesclar replay e eventos live sem duplicar nem inventar erros

**Classificação:** C · P2. **Dependências de entrada:** EVT-01 para semântica comum de falha.

**Origem:** H-F10.
**Detalhamento técnico:** revisar `src/client/lilka/features/task-workflow/hooks/useLiveTaskProgress.ts` e `task-live-subscription.manager.ts`; mesclar snapshot/replay/live por eventId e cursor estável. Não transformar falha de reconexão da subscription em erro de execução; representar conexão separadamente. Estado completed não deve receber Run error sem evento real correspondente.
**Critérios de aceite:** exatamente um item por evento persistido; reconnect/reabrir preservam ordem e contagem; branches simultâneos permanecem distintos; erro real aparece uma vez e mantém causa; falha de conexão mostra recuperação sem mudar status do run.
**Testes a adicionar:** replay+live sobrepostos, duplicatas, fora de ordem, reconexão, completed com disconnect e erro real.

**Validação de QA:** repetir Parallel com dois marcadores, desconectar/reconectar transporte de teste e comparar UI/journal.

### EVT-03 Terminalizar e correlacionar traces em falha anterior à geração

**Classificação:** C · P2. **Dependências de entrada:** EVT-01.

**Origem:** H-F13, incluindo o trace de compressão observado no mesmo grupo causal. Run terminal não deve deixar trace running órfão.

**Detalhamento técnico:** revisar `src/server/lilka/messages/domain/services/generation-run-hook-diagnostics.service.ts`, `src/server/lilka/messages/outbound/adapters/hook-lifecycle-trace.writer.ts` e o fluxo preturn/compaction. Propagar identidade de run, operação e conversa quando esta já existe; terminalizar em finally para sucesso, stop, continue, timeout e cancelamento. Se a conversa ainda não existir, manter correlação explícita recuperável sem inventar uma mensagem aceita ou um conversationId inválido. Separar falha de gravação diagnóstica da causa original; retry de fechamento idempotente não pode duplicar eventos. Recuperação de traces antigos só com evidência de terminalidade e sem execução ativa, nunca por atualização em massa indiscriminada.

**Critérios de aceite:** hook stop exit7 termina run e trace com a causa correta, sem model.request; continue registra a falha e permite a geração; consulta por conversa/operação encontra o trace; operações manuais de compressão também encerram; nenhum trace novo permanece running depois de resultado terminal confirmado. Não criar mensagem fantasma para obter vínculo.

**Testes a adicionar:** integração stop antes de aceitar mensagem, continue/sucesso/cancelamento/timeout, compressão fallback, falha no writer e retry do fechamento; consistência das chaves/correlação e ausência de eventos de modelo no stop.

**Validação de QA:** executar scripts QA stop e continue em conversas identificadas, abrir inspeção, comparar estados após terminar e após reabrir. Corroborar metadados para distinguir trace incorreto de processo realmente ativo. Restituir hooks OFF.

### EVT-04 Inspecionar hooks no Work e apresentar a causa correta

**Classificação:** C · P2. **Dependências de entrada:** EVT-01 e EVT-03.

**Origem:** HL-08 e HL-09. Execução do hook aconteceu, mas não tinha inspeção descoberta; erro local foi apresentado como indisponibilidade de provider.

**Detalhamento técnico:** integrar `src/client/lilka/features/hooks/inspection/HookExecutionInspection.tsx` ao Work por turno/run. Mostrar origem user/project/agent, evento, actionId, executor, política, duração, efeito, resultado/código e stderr limitado/redigido; link para a configuração autorizada. Não expor conteúdo privado de outro principal nem parâmetros secretos. Mapear falha de hook antes da geração separadamente de falha de provider; Resend deve explicar que repete a mesma regra enquanto estiver ativa. Consumir eventos/consultas existentes, sem criar journal paralelo de estado.

**Critérios de aceite:** usuário encontra plano efetivo e execução pelo chat, inclusive em falha preturn; stop identifica hook/script e não culpa provider; continue conserva o diagnóstico sem bloquear resposta; configurações apagadas continuam identificáveis pelo snapshot do evento; falta de permissão impede inspeção e edição fora do escopo.

**Testes a adicionar:** DOM estados sem hook/sucesso/continue/stop, configuração removida, link e foco; integração de consulta autorizada A/B e redaction de stdout/stderr/args; erro sem provider request conserva origem hook.

**Validação de QA:** marker/fail em escopos pessoal/projeto/agente, abrir detalhes na UI e navegar até configuração. Conferir evento/política/resultado contra trace; usar apenas scripts sintéticos, restaurar OFF e não gravar secrets nos artefatos.

### EVT-05 Usage distingue consumo desconhecido de zero observado

**Classificação:** C · P2. **Dependências de entrada:** CFG-01 e envelope de metadados da execução; QUA-01.

**Origem/prioridade:** USAGE-01, P2.

**Detalhamento técnico:** `src/client/lilka/features/console/views/AiView/UsageTab.tsx`, `src/server/lilka/models/domain/use-cases/query-ai-usage.use-case.ts`, `src/server/shared/helpers/language-model-usage.helper.ts` e persistência de execução ACP. Usar contagem nullable/coverage explícita para métricas não reportadas; zero numérico apenas quando observado. Guardar backend/modelo selecionado como contexto separado de modelo efetivamente reportado, sem inventar que são iguais. Agregação deve apresentar parcelas medidas, chamadas sem usage e custo indisponível, sem converter ausência em grátis. Manter compatibilidade de registros históricos sem modificar valores conhecidos.

**Critérios de aceite:** chamada Cursor sem usage mostra tokens indisponíveis, não0 medido; modelo selecionado aparece como tal; total misto distingue medido e não medido; custo desconhecido não é zero; registros com zero reportado continuam0.

**Testes a adicionar:** agregação unknown/zero/positive/misto, sem preço, modelo escolhido versus reportado, histórico sem metadados; DOM labels/tooltip/locale e filtros; contrato não vaza auth do provider.

**Validação de QA:** chat Cursor real e geração fixture com usage conhecido; comparar contadores antes/depois e export/relatório se existente. Ausência de dados no ACP não impede aceite se UI informa limitação corretamente; não afirmar custo real a partir do app.


## Domínio 4 Hooks autoria e agendamento

### AUT-01 Recuperar projeto legado sem atribuir titularidade por suposição

**Classificação:** C · P1. **Dependências de entrada:** Política de prova de titularidade na fase 0.

**Origem:** parte residual H-F05/HL-01; criação nova já corrigida.
**Detalhamento técnico:** definir prova de titularidade para projetos locais pré-autenticação. Não atribuir todos ownerIdNULL ao login atual. Oferecer diagnóstico e fluxo explícito de reivindicação/recuperação apenas com evidência local/remote de ownership, auditável e atômico; se prova impossível, explicar impossibilidade e permitir exportação/clone autorizado. Revisar guard em `src/server/lilka/hooks/inbound/hook-configuration.service.ts` e contrato de projeto; não afrouxar guard nem incluir owner no input público de create.
**Critérios de aceite:** projetos novos continuam corretos; ownerNULL não vira do primeiro usuário; outro ator não reivindica; com prova válida, recuperação restaura editor do projeto original e preserva conteúdo; sem prova, reivindicação é negada e exportação/clone autorizado preserva o original e permite configurar hooks no novo projeto; projetos remotos seguem autoridade do servidor.
**Testes a adicionar:** integração com dois atores e NULL, prova inválida, replay, concorrência e rollback.

**Validação de QA:** backup dedicado e projeto legado sintético; nunca usar bulk claim nos dados pessoais.

**Direção de segurança:** quando não houver prova suficiente, a alternativa é exportação/clone para projeto explicitamente pertencente ao usuário, preservando referências e explicando limites. Login atual, acesso à pasta ou ownerIdNULL isoladamente não autorizam reivindicação, sobretudo em projeto remoto. A correção de criação nova não é refeita nesta task.

### AUT-02 Alinhar referências elegíveis e impedir recursão detectável

**Classificação:** C · P2. **Dependências de entrada:** EVT-01/EVT-04 para diagnóstico; autoridade de escopo existente.

**Origem:** H-F06/HL-04; H-F07/HL-07.
**Detalhamento técnico:** em `src/client/lilka/features/hooks/ScopedHookConfiguration.tsx` e `HookActionEditor.tsx`, usar opções elegíveis derivadas do mesmo contrato de escopo do servidor: hook pessoal somente recurso global autorizado. Motivo de opção desabilitada acessível. Validar self-reference na configuração quando detectável; manter proteção runtime contra ciclo indireto/concorrrente. Preservar código HOOK_AGENT_RECURSION em `src/server/lilka/messages/domain/services/hook-configuration-error.ts`, distinguindo referência ausente/fora de escopo.
**Critérios de aceite:** formulário não oferece opção que servidor necessariamente rejeita; deep link/input adulterado continua negado; self recusado com mensagem específica; ciclo A→B→A encerra finitamente com cadeia redigida e link ao hook correto.
**Testes a adicionar:** matriz user/project/agent × recurso global/local/estrangeiro; self/ciclo/target apagado; componente + integração.

**Validação de QA:** salvar hook pessoal global válido, conferir agente local indisponível; reproduzir self e ciclo sintéticos, restaurar off.

### AUT-03 Criar skill com script e manifesto de forma estruturada

**Classificação:** C · P2. **Dependências de entrada:** Schema/catálogo existente; PKG-01 para vínculos estáveis.

**Origem:** HL-03; execução e binding HL-15 já passaram.
**Detalhamento técnico:** assistente em editor de skill para nome, entrypoint, argumentos, runtime e efeitos; criar arquivos+manifesto como operação atômica ou draft validável, preservando editor avançado. Reutilizar catálogo `src/server/lilka/hooks/outbound/actions/registered-skill-script.catalog.ts` e schema do manifesto; não aceitar caminho fora da raiz ou executável não autorizado.
**Critérios de aceite:** usuário cria marker script sem escrever JSON nem ordem manual de arquivos; erro indica campo/arquivo e não deixa pacote parcial ativo; export/import mantém contrato; skill existente continua editável.
**Testes a adicionar:** validação schema/path traversal/entrypoint ausente, commit/rollback pacote, import equivalente e componente.

**Validação de QA:** criar marker/fail pela UI e executar via skill e hook; confirmar stdout/exit esperados sem recorrer a shell externo.

### AUT-04 Anunciar e selecionar somente destinos de cron suportados

**Classificação:** C · P2. **Dependências de entrada:** Verificar contrato atual de destino antes de ampliar formulário.

**Origem:** HL-05. O formulário só oferece agência, enquanto a ajuda promete agente/conversa.

**Detalhamento técnico:** conferir `src/client/lilka/features/projects/views/sections/ProjectTriggersSection.tsx`, `src/client/lilka/features/console/views/TriggersView.tsx` e `src/server/lilka/triggers/domain/services/trigger-configuration.ts`. Construir a UI e o schema de tool a partir dos destinos realmente executáveis. Expor seletor agência/agente/conversa somente para tipos com caminho backend completo; caso apenas agência esteja suportada, corrigir ajuda/validação e deixar expansão como decisão futura, sem inventar suporte. Não confundir conversationId de origem com destino de execução. Preservar projeto, timezone e entrada existentes ao editar.

**Critérios de aceite:** nenhum destino é anunciado sem poder ser salvo e executado; campos obrigatórios acompanham o tipo; alvo apagado/fora do projeto gera erro compreensível; salvar falha sem alterar cron anterior; tools e UI aceitam o mesmo contrato. Não mudar cron existente para um destino diferente silenciosamente.

**Testes a adicionar:** tabela destino suportado/não suportado/ausente/estrangeiro, integração de cada tipo anunciado até criação da execução e regressão do cron→agência atual; DOM de troca de tipo e conservação do draft.

**Validação de QA:** cron sintético para cada tipo efetivamente suportado, marcador próprio e vínculo verificável ao destino. Confirmar uma execução real, pausar e conferir ausência de novos disparos. Não contar texto de ajuda corrigido como implementação de novos destinos.

### AUT-05 Expor próxima ocorrência e última execução do scheduler

**Classificação:** C · P2. **Dependências de entrada:** AUT-04; EVT-02 para correlação de execução.

**Origem:** HL-06. Disparo cron já funcionou; falta observabilidade no editor/lista.

**Detalhamento técnico:** API de trigger deve retornar nextFireAt, timezone, lastAttemptAt, resultado, atraso/indisponibilidade e referência estável de tarefa/run. Servidor é a fonte do calendário; cliente apenas formata com fuso explícito. Distinguir scheduler desktop e execução cloud, incluindo necessidade de desktop ativo e pausa. Reutilizar IDs dos eventos de disparo, sem inferir última tarefa por busca textual. Associar erros de target/dispatch à tentativa, não a uma geração inexistente.

**Critérios de aceite:** cron ativo informa próximo horário/fuso; pausado não promete disparo; última tentativa navega para o run correto; estado nunca executado é explícito; atraso/erro/offline são distinguíveis; DST, mudança de fuso e restart mantêm coerência.

**Testes a adicionar:** relógio falso com cron/timezone/DST; pausa/reinício/atraso, disparos concorrentes e idempotência; integração trigger→task→link; DOM loading/sem histórico/falha e locale.

**Validação de QA:** cron QA a cada minuto em America/Sao_Paulo, observar previsão, aguardar uma execução e seguir link; pausar, reabrir e verificar que não surgem tarefas novas. Comparar timestamps de servidor e UI, sem interpretar espera breve como falha do scheduler.

## Domínio 5 Contexto e compressão

### CTX-01 Separar papel do filho e objetivo original na subagência

**Classificação:** C · P2. **Dependências de entrada:** EVT-02/EVT-04 para proveniência observável.

**Origem:** H-F11. A delegação real aconteceu, mas o filho recebeu instrução de delegar novamente e relatou que não havia executado a filha.

**Detalhamento técnico:** em `src/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case.ts`, construir blocos distintos para objetivo original, invocação do pai já realizada, agência/etapa local, entradas recebidas, ferramentas disponíveis, destino permitido e retorno esperado. Ancestralidade deve vir do contexto confiável do runtime, não de campos fornecidos pelo modelo. Não repetir a instrução do pai como comando local nem duplicar memórias/guias já injetados pelo mesmo mecanismo. Identificar executor e etapa na saída mostrada ao usuário.

**Critérios de aceite:** contexto entregue ao filho declara inequivocamente que ele já está executando a delegação; preserva dados necessários sem comandar redelegação; retorno é correlacionado ao pai correto; limites de profundidade/escopo não mudam. Não exigir uma frase exata do modelo como única prova: estrutura e execução precisam concordar.

**Testes a adicionar:** contrato estrutural dos blocos e da ancestralidade, evitando snapshot gigante de prosa; integração pai→filho→terminal→retorno, dois pais concorrentes e profundidade limite; regressão de injeção sem duplicatas por origem.

**Validação de QA:** mãe/filha sintéticas com marcadores diferentes, LLM real; comparar contexto efetivo, traces e relato de papel do filho. Confirmar uma execução da filha e retorno ao pai, sem nova delegação desnecessária.

### CTX-02 Descrever defaults e herança de injeção conforme estado efetivo

**Classificação:** C · P3. **Dependências de entrada:** CFG-01; contratos de configuração de agente.

**Origem:** H-F04. Ajuda dizia que ambas as injeções eram OFF, mas controles salvos estavam ON.

**Detalhamento técnico:** `src/client/lilka/features/workshop/editors/agents/AgentIdentitySection.tsx` deve apresentar valor explícito, herdado e default a partir do contrato vigente. Reutilizar resolução server-side quando houver herança; não trocar defaults para fazer a descrição parecer correta. Diferenciar skill inline e recuperação semântica de Knowledge, com impacto esperado no contexto e indicação de origem. Catálogo de tradução cobre os textos nativos.

**Critérios de aceite:** novo agente, clone e agente com override mostram ajuda compatível com os valores persistidos; reload mantém correspondência; configuração herdada é distinguível de explícita; nenhuma mudança de defaults, grants ou consumo é feita silenciosamente.

**Testes a adicionar:** componentes com undefined/herdado/true/false e clone; contrato de serialização/defaults e caso de registro legado sem campo; teste da configuração efetiva entregue ao builder para verificar que a UI não promete outro valor.

**Validação de QA:** criar agente QA, inspecionar os dois controles, salvar override, reabrir e comparar estado efetivo antes de gerar. Conferir UI PT/EN, preservando preferências anteriores ao terminar.

### CTX-03 Informar elegibilidade e resultado real da compressão

**Classificação:** C · P2. **Dependências de entrada:** EVT-03/EVT-04 para rastreabilidade.

**Origem:** HL-14. Hook pessoal e checkpoint fallback passaram; não planejar conserto fictício de execução.
**Detalhamento técnico:** `src/client/lilka/features/chat/components/ContextWindowControl/ContextWindowControl.tsx` e `src/server/lilka/messages/domain/services/conversation-compaction.service.ts` retornam resultado tipado no_op/completed/failed, fontes elegíveis, preservadas, checkpoint, estratégia (LLM/fallback) e estimativa antes/depois. Desabilitar quando elegibilidade conhecida zero; revalidar no servidor.
**Critérios de aceite:** um turno explica preservação do último turno/no-op; dois+ turnos mostram efeito e estratégia real; token estimado que cresce não aparece como economia; nenhuma duplicação do último turno/checkpoint/contexto.
**Testes a adicionar:** zero/um/dois turnos, checkpoint existente, corrida de nova mensagem, falha LLM→fallback, idempotência e integridade de fontes.

**Validação de QA:** antes/depois com texto sintético e hook compression, confirmar feedback versus checkpoint sem afirmar LLM quando modelCallId nulo.

## Domínio 6 Memória crônicas e histórico

### MEM-01 Configurar curador de Crônicas no principal correto

**Classificação:** C · P1. **Dependências de entrada:** CFG-01/CFG-04; definição de binding por principal.

**Origem:** HL-02 e HL-10 (uma causa/domínio, não duplicar).
**Detalhamento técnico:** `src/server/lilka/memories/inbound/routers/history.router.ts` usa agência global fixa; instalar clone de projeto não atende requisito. Definir binding de runtime do curador por principal autenticado (usuário/projeto autorizado), mantendo definição nativa e identidade protegidas e imutáveis. UI `src/client/lilka/features/projects/harness/sections/HarnessChroniclesContent.tsx` deve apresentar requisitos por nome e abrir configuração autorizada; tools espelham mesmo contrato. Nunca conceder update_agent global irrestrito como atalho.
**Critérios de aceite:** usuário autorizado configura runtime tool-capable no fluxo oferecido, habilita Crônicas e produz uma crônica de evidência sintética; não autorizado é negado; modelo incompatível explica motivo; desativar cessa novos batches; clone sem binding não é apresentado como solução.
**Testes a adicionar:** permissão/binding/identidade protegida, modelo sem tools, geração/publicação idempotente, falha e retry sem duplicação, isolamento evidência A/B.

**Validação de QA:** usar exclusivamente corpus sintético e consentimento explícito; verificar conteúdo, fontes e destino; não ativar captura pessoal existente.

**Direção recomendada para o binding:** manter definição/identidade nativa imutável e resolver runtime por principal autenticado (usuário/projeto autorizado). Não permitir que configurar o curador de uma conta altere o runtime de outra conta por meio de um singleton global mutável. Testar dois usuários com bindings distintos e negar edição de identidade. Se a implementação atual não comportar esse contrato, registrar a decisão/migração necessária antes da mudança, sem usar update_agent global irrestrito.

### MEM-02 Atribuir histórico por projeto com consentimento e prévia claros

**Classificação:** C · P3. **Dependências de entrada:** Guards de consentimento/escopo existentes; não depende de habilitar Crônicas.

**Origem:** HL-13.

**Detalhamento técnico:** evolução das superfícies `src/client/lilka/features/memories/components/HistoryPanel.tsx`, `HistoryCaptureControls.tsx`, `HistoryOperations.tsx` e contrato do serviço `src/server/lilka/memories/domain/services/history.service.ts`. O formulário de regras está em `HistoryOperations.tsx` (legend history.controls.rules/rulesHelp); conferir a composição do painel antes da edição. Substituir UUID manual por projetos autorizados com nome/identificador secundário; fonte app/domain/folder estruturada, normalização existente e preview do vínculo. Explicar separadamente captura privada e atribuição/compartilhamento. Unidades legíveis de retenção/bytes mantendo valores exatos no contrato. Não ampliar consentimento nem ativar captura ao salvar regra.

**Critérios de aceite:** projeto selecionado é autorizado no servidor; preview mostra origem/destino e o que não será compartilhado; salvar/cancelar preserva consentimento; regra inválida/fora do projeto é negada; UUID de projeto removido tem recuperação clara.

**Testes a adicionar:** DOM seleção/preview/unidades; integração autorização e escopo, domínio/pasta normalizados, projeto removido e consentimento ausente; teste negativo que nova regra não ativa captura nem compartilha fonte não autorizada.

**Validação de QA:** dois projetos sintéticos, evidência de app/domínio/pasta sintética, verificar vínculo permitido e ausência no outro; nenhum histórico pessoal usado ou enviado a LLM. Deixar captura desligada e restaurar regras de fixture ao terminar.

## Domínio 7 Work Browser e WebMCP

### BR-01 Validar refs de snapshot e escrita somente em alvo editável

**Classificação:** C · P1. **Dependências de entrada:** Nenhuma.

**Origem/prioridade:** BROWSER-05, P1. Reproduzido: alternar snapshot interativo/completo reutiliza `e1`; `type` em contêiner substitui todo o DOM.

**Detalhamento técnico:** trabalhar em `src/client/lilka/electron/work-browser-snapshot.ts`, `work-browser-bridge.ts`, `src/server/lilka/tools/outbound/tools/system/work-browser/work-browser.tools.ts` e contrato `work-browser.port.ts`. Associar refs a geração de snapshot, aba, documento e projeto; invalidar após novo snapshot/navegação/destruição. Evitar interpolação livre do ref em script/CSS; validar formato e serializar argumentos. `type` aceita somente input textual habilitado, textarea ou contenteditable válido; negar body/div não editável, readonly/disabled, input não textual e conteúdo destacado. Não usar `textContent` como fallback genérico. Retornar código recuperável e orientação para novo snapshot, sem mutação parcial. Eventos input/change devem preservar comportamento normal de formulário e submit explícito. Validar click com o mesmo vínculo temporal.

**Critérios de aceite:** (1) ref antigo não aponta silenciosamente para outro nó; (2) tentativa de escrever em body/div deixa DOM e formulário intactos; (3) texto/textarea/contenteditable funcionam com Unicode e aspas; (4) projeto/aba estrangeiros não são acessíveis; (5) agente consegue atualizar fixture e salvar cookie/storage com refs atuais, sem recuperar página manualmente.

**Testes a adicionar:** unidade para geração/invalidação/validação de alvo; integração Electron com snapshot interativo→completo→type antigo e navegação→click antigo; negativos readonly/disabled/password policy atual/ref malicioso; positivos text/textarea/contenteditable e evento input; isolamento A/B. Usar fixture sem serviços externos.

**Validação de QA:** app instalado, projeto A/B, Cursor com apenas work_browser. Reproduzir sequência destrutiva original e provar erro sem mudança visual/AX; depois snapshot atual→digitar→snapshot→salvar→confirmar outputs e screenshot. Registrar IDs reais e resultado efetivo, limpar apenas dados QA.


### BR-02 Garantir contraste padrão do guest

**Classificação:** C · P2. **Dependências de entrada:** Nenhuma.

**Origem/prioridade:** BROWSER-02, P2.

**Detalhamento técnico:** revisar criação de guest em `work-browser-bridge.ts`, `work-browser-session.ts` e `src/client/lilka/features/projects/views/browser/`. Definir fundo padrão coerente com o documento/Chromium, evitando transparência preta herdada do shell. Respeitar backgrounds explícitos e `color-scheme` da página; não aplicar inversão ou CSS global sobre sites.

**Critérios de aceite:** fixture HTML sem CSS mantém texto padrão legível em Lilka claro/escuro; páginas com background explícito e color-scheme dark mantêm cores autorais; screenshot do agente e UI têm o mesmo resultado; sem alteração de cookies/perfis.

**Testes a adicionar:** integração guest com HTML sem CSS, background branco explícito, dark explícito e iframe; screenshot comparativo/light-dark com critérios de contraste do texto padrão. Teste de regressão do particionamento existente.

**Validação de QA:** abrir as quatro fixtures, alternar tema e restaurar Lilka Default; comparar visual e screenshot de ferramenta. Não confundir AX legível com contraste visual aprovado.


### BR-03 Expor disponibilidade e ativação consciente de WebMCP

**Classificação:** O · P2. **Dependências de entrada:** BR-01; decisão de opção pública e suporte efetivo do runtime.

**Origem/prioridade:** BROWSER-01, P2/oportunidade. WebMCP ativo ainda não foi exercitado.

**Detalhamento técnico:** `work-browser-webmcp.ts`, `work-browser-bridge.ts`, contrato/adapter de browser e UI browser. Expor estados separados: runtime sem suporte, recurso desligado, reinício necessário, página sem API e página com zero/ferramentas publicadas. Se ativação for suportada pelo produto, guardar preferência local tipada, aplicá-la antes de `app.whenReady()`, explicitar reinício e compatibilidade da variável legada. Não declarar suporte apenas porque flag foi anexada; verificar API efetiva no guest. DOM fallback permanece. Não autoativar features experimentais nem reiniciar sem ação do usuário.

**Critérios de aceite:** usuário/agente recebem motivo verificável para `supported:false`; ambiente desativado continua navegável; preferência só passa a efetiva após reinício; páginas com API registram/listam/executam ferramenta sintética sem atravessar projeto; runtime incompatível informa limitação e não promete ativação funcional.

**Testes a adicionar:** matriz flag/preferência/runtime/página; contrato de resultado com reason/capability; falha da API não derruba DOM; integração com fixture WebMCP suportada e, separadamente, runtime sem suporte. Nunca mockar suporte e chamar isso de E2E.

**Validação de QA:** instalação de teste com backup de preferência e perfil; verificar disabled, pending restart, effective supported e page unsupported. Em runtime compatível, executar qa_echo_marker com agente real, comparar retorno e estado da página. Restaurar preferência original. Se a versão empacotada não suportar API, registrar bloqueio e concluir somente diagnóstico/fallback, sem afirmar execução WebMCP.


## Domínio 8 Plugins skills marketplace e MCP

### PKG-01 Manter binding de plugin íntegro ao editar capacidades

**Classificação:** C · P1. **Dependências de entrada:** Autoridade de permissões existente; coordenação com CFG-04 sem bloquear integridade do binding.

**Origem/prioridade:** PLUGIN-01, P1. Binding ativo apontava permissionId inexistente; workaround OFF/ON passou.

**Detalhamento técnico:** `src/server/lilka/plugins/application/services/native-plugin.service.ts`, `src/server/lilka/agents/outbound/adapters/agent.repository.adapter.ts`, `src/client/lilka/features/workshop/editors/agents/AgentCapabilitiesSection.tsx` e `src/client/lilka/features/console/views/PluginsView/PluginsView.tsx`. Revisar atualização integral de permissões a partir de estado antigo; preservar identidade/referências de grants geridos por plugin ou reconciliá-las transacionalmente. Invalidar queries de agente, bindings e permissões depois de qualquer editor. bind idempotente deve reparar referência ausente, sem criar duplicatas ou reativar pacote explicitamente desativado. Negação continua segura se reparo não puder concluir; apresentar estado degradado.

**Critérios de aceite:** habilitar skill→editar tools/MCP→salvar/reabrir mantém grant válido e skill disponível; remoção de tool não remove grant não relacionado; desativar plugin retira acesso efetivo; repetição não duplica permissões; edições concorrentes não restauram concessões removidas por outra ação; projeto estrangeiro permanece negado.

**Testes a adicionar:** integração real de repository/service reproduzindo sequência e verificando foreign references; bind idempotente com registro órfão; falha no meio da transação; concorrência/revisão de payload; DOM cache invalidation e contagem ativa após reload; executor ACP recebe skill somente com grant válido.

**Validação de QA:** fixture qa42-desktop-audit local, habilitar só skill, editar tool e MCP não relacionado, recarregar, nova conversa Cursor e solicitar frase oculta. Desativar e comprovar ausência em nova conversa. Restaurar OFF, MCP disconnected; não publicar pacote.


### PKG-02 Instalar skill com destino e próximo passo claros

**Classificação:** C · P2. **Dependências de entrada:** PKG-01.

**Origem/prioridade:** MARKET-01, P2.

**Detalhamento técnico:** `src/client/lilka/features/console/views/MarketView/MarketplaceDetailPanel.tsx`, `src/server/lilka/marketplace-catalog/application/marketplace-catalog.service.ts` e router correspondente. Confirmar primeiro escopo real atual da instalação e contrato de remoção. Antes de instalar mostrar destino/pessoal/projeto e compatibilidade; depois oferecer abrir pacote, vincular/clonar no projeto quando suportado e gerenciar/desinstalar com impacto nos bindings. Não prometer remoção se backend não suporta; implementar contrato seguro ou mostrar limite real. Reutilizar domínio de plugins/skills, sem uma segunda fonte de verdade.

**Critérios de aceite:** usuário sabe onde instala antes de confirmar; Installed traz próximo passo funcional; item continua acessível após restart; remoção suportada explicita impacto e não remove recurso de outro projeto; se compartilhado, informa dependências e exige decisão local do usuário.

**Testes a adicionar:** contratos destino versus entidade criada; retry instalação sem duplicatas; versão indisponível; binding ativo ao remover; cancelamento; DOM before/after e ações encaminhando ao recurso correto.

**Validação de QA:** skill gratuita local/fixture sem publicação; instalar→abrir/vincular→usar em agente QA→gerenciar. Remover somente fixture dedicada e confirmar ausência efetiva; preservar grill-me já instalado até decisão de limpeza.


### PKG-03 Exibir metadados e disponibilidade verificáveis no catálogo

**Classificação:** C · P2. **Dependências de entrada:** Contrato API/cliente de catálogo.

**Origem/prioridade:** MARKET-02/03, P2/P3.

**Detalhamento técnico:** `MarketplaceDetailPanel.tsx`, marketplace-catalog.service e `src/server/api/marketplace/domain/services/marketplace.service.ts`/validadores. Substituir zero fixo de comentários por ausência/indisponível até haver contrato real; não implementar subsistema de comentários apenas para preencher contador. Categorias, origem, compatibilidade e versão instalável vêm de dados verificáveis, diferenciando referência externa de pacote executável. Motivo de Install desabilitado visível no próprio detalhe e acessível por teclado. Corrigir mapeamento específico apenas após identificar proveniência do item, não reclassificar todos por heurística de nome.

**Critérios de aceite:** sem dados de comentários, UI não afirma zero medido; Image Converter Pro não promete tema de ícones aplicável se for extensão externa incompatível; pacote sem versão exibe motivo antes do Preview; respostas antigas com campos ausentes têm fallback honesto.

**Testes a adicionar:** DTO/mapeamento icon-theme versus extensão externa, versão ausente, compatibilidade desconhecida, comentários undefined/zero real/nonzero se contrato existir; DOM estado disabled e motivo; regressão item realmente instalável.

**Validação de QA:** comparar item problemático e fixture de tema válido; conferir detalhe/Preview/instalação concordantes. Não publicar nem comprar pacotes para teste.


### PKG-04 Explicar allowlist MCP e erros no campo correto

**Classificação:** C · P2. **Dependências de entrada:** Nenhuma.

**Origem/prioridade:** MCP-01, P2.

**Detalhamento técnico:** `src/client/lilka/features/console/views/McpView/McpEditorPanel.tsx`, `src/server/lilka/mcps/domain/services/mcp-security-policy.service.ts` e contratos de create/update. Apresentar nomes de executáveis permitidos originados da mesma política do servidor e mensagem direta no campo command. Não duplicar lista estática no cliente; não expor caminhos/ambiente/segredos. Preservar rejeição de paths absolutos e executáveis não permitidos. Associar erro por campo sem serializar Zod/array JSON ao usuário. Lista de permissão é informativa, não concessão de execução automática.

**Critérios de aceite:** usuário descobre política antes de salvar; /usr/bin/python3 e python3 continuam negados com mensagem compreensível; node permitido salva/conecta à fixture; erro não apaga outros campos nem configuração anterior; args/secrets não vazam em mensagem.

**Testes a adicionar:** política shared-contract, command inválido/absoluto/não permitido, args válidos, resposta error field; DOM message/aria-invalid e preservação do draft; integração stdio Node e desconexão após teste.

**Validação de QA:** repetir erros originais sem contornar política; conectar fixture Node, listar e executar qa_echo real, desconectar e retirar grant QA. HTTP/SSE permanecem lacuna separada, sem alegação de defeito.


## Domínio 9 Ingestão de Knowledge

### KNO-01 Corrigir upload gerenciado e concluir ingestão com integridade

**Classificação:** C · P1. **Dependências de entrada:** Nenhuma.

**Origem/prioridade:** KNOWLEDGE-01, P1; upload Markdown581bytes falha com chunk number35. Causa ainda a confirmar.

**Detalhamento técnico:** `src/server/lilka/knowledge-labs/inbound/controllers/knowledge-upload.controller.ts`, extractor e `KnowledgeLabDetail.tsx`/`HarnessKnowledgeContent.tsx`. Reproduzir body real Fastify/Bun antes de escolher correção. Route hoje faz pipeline de request.body como Readable; normalizar Buffer/Uint8Array/stream com byte ownership explícito, sem iterar Buffer como números. Manter limites, sniff MIME/extensão, path containment, flags wx, limpeza de partial/promoted em falha e acesso ao lab/projeto. Erros de domínio diretos, sem stack ou caminhos sensíveis; UI preserva arquivo selecionado e permite retry consciente.

**Critérios de aceite:** Markdown sintético chega byte a byte, cria exatamente uma fonte e Sync chega READY; busca retorna conteúdo e source/chunk corretos; vazio/oversize/MIME inválido/lab estrangeiro negados sem fonte/arquivo órfão; aborto não deixa partial; retry não duplica silenciosamente a fonte; falha exibe ação e causa compreensível.

**Testes a adicionar:** integração HTTP no runtime Bun/Fastify real com 581bytes, UTF-8, múltiplos chunks, corpo Buffer e stream, aborto, limite±1, extensão falsa, symlink escape, falha após rename/addSource. Verificar hash do destino e ausência de órfãos. Não incluir Office adiado.

**Validação de QA:** app instalado, managed upload de md/txt sintéticos, Sync, busca UI e Cursor com grant salvo/recarregado; comparar frase não fornecida no prompt. Repetir falha controlada e recuperação. Text fallback deve continuar passando. Credenciais/arquivos pessoais intocados.


## Domínio 10 Arquivos e acessibilidade do desktop

### DSK-01 Salvar documento avulso com destino explícito

**Classificação:** C · P2. **Dependências de entrada:** Nenhuma.

**Origem:** SHELL-11.

**Detalhamento técnico:** em `src/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.tsx`, `src/client/lilka/features/code/utils/scratchDocuments.ts` e `src/client/lilka/features/code/hooks/useMonacoEditor.ts`, tratar scratch como documento editável em memória, sem encaminhar seu identificador virtual à mutation filesystem. Cmd+S abre escolha de pasta/nome dentro do workspace ativo; após criação bem-sucedida, converter a aba para o caminho real, atualizar explorador e preservar seleção/conteúdo. Cancelamento mantém rascunho. Colisão exige confirmação ou novo nome, nunca overwrite implícito. Falha de gravação mantém conteúdo e permite repetir. Usar validação de caminho e guard existente no servidor; não permitir atravessar limites por `../`/symlink.

**Critérios de aceite:** Untitled aceita edição; Save solicita destino; cancelar não cria arquivo nem perde texto; sucesso persiste os bytes e elimina estado dirty; erros não perdem conteúdo; alternar worktree não grava no anterior por acidente. Salvar arquivo existente continua funcionando.

**Testes a adicionar:** DOM com scratch→cancelar→salvar, colisão e erro transitório; integração do filesystem para nome inválido/traversal/symlink e workspace distinto; regressão de undo/redo e arquivo existente. Evitar teste baseado só em strings de fonte.

**Validação de QA:** criar scratch com Unicode e múltiplas linhas, cancelar, salvar em subpasta de projeto sintético, fechar/reabrir e verificar bytes no arquivo/diff. Repetir em segundo worktree e simular permissão de escrita negada em fixture. Não usar arquivos pessoais.

### DSK-02 Corrigir geometria do painel e toolbar de imagem

**Classificação:** C · P2. **Dependências de entrada:** Nenhuma.

**Origem:** SHELL-09, SHELL-10.

**Detalhamento técnico:** revisar composição de `ProjectWorkPage.tsx`, `WorkspaceFilesPanel.tsx`, `ReviewPanelViewToggle.tsx` (em `src/client/lilka/features/projects/views/`) e `src/client/lilka/features/code/documents/strategies/image/ImageViewer.tsx`. Reserva única de espaço para título/worktree e toolbar do painel; definir proprietário do posicionamento em vez de elevar z-index indiscriminadamente. Toolbar compacta ou overflow acessível para largura de 360 CSS px. Centro do chat e navegação contextual à direita permanecem contratos do workspace.

**Critérios de aceite:** expandir/restaurar não cobre abas, Files ou worktree; cada alvo visual corresponde ao elemento acessível; Download/Fit/zoom/Ask AI ficam integralmente disponíveis em 360 px; foco não fica preso no seletor; teclado alcança todos controles.

**Testes a adicionar:** browser com bounding boxes/hit-testing e screenshots em painel 360 px, largura expandida e viewport menor; teste teclado de expandir→Files→restaurar e overflow da imagem. Não depender exclusivamente de snapshots visuais.

**Validação de QA:** repetir o caminho real imagem→expandir→Files→restaurar por mouse e teclado; verificar zoom 100→125→Fit e download de PNG sintético. Testar tema claro/escuro e escala de texto.

### DSK-03 Anunciar erros e usar nomes acessíveis da ação correta

**Classificação:** C · P2. **Dependências de entrada:** Nenhuma.

**Origem:** SHELL-01, SHELL-12.

**Detalhamento técnico:** `src/client/lilka/features/projects/components/NewProjectDialog.tsx`: erro persistente associado ao campo de pasta com aria-describedby/aria-invalid e região alert; explicar regra raiz Git sem bloquear pastas válidas sem Git. `src/client/lilka/features/code/components/organisms/CodeExplorer/CodeExplorer.tsx` e `src/client/lilka/features/chat/components/RenameDialog/RenameDialog.tsx`: tornar rótulo de cancelar contextual, sem reutilizar mensagem de conversa para New file. Revisar traduções en/pt/es tocadas.

**Critérios de aceite:** subpasta Git inválida informa causa visual e acessível; usuário corrige e salva sem reabrir modal; pasta válida sem Git continua aceita; New file anuncia cancelamento de criação de arquivo no idioma ativo.

**Testes a adicionar:** DOM de erro assíncrono com associação ao campo, limpeza após correção e foco; integração preservando validação backend; nome acessível específico de criação/rename de arquivo e conversa.

**Validação de QA:** três fixtures: raiz Git, subpasta Git e pasta sem Git. Capturar árvore AX e verificar erro após Save. Percorrer diálogo de arquivo só com teclado em PT/EN e confirmar fechamento sem arquivo criado.

### DSK-04 Tornar a saída do terminal acessível

**Classificação:** C · P2. **Dependências de entrada:** Nenhuma.

**Origem:** SHELL-06.

**Detalhamento técnico:** `src/client/lilka/features/code/components/organisms/TerminalView/TerminalView.tsx`: habilitar suporte de leitor de tela da biblioteca efetivamente usada ou fornecer transcript textual limitado, sincronizado por sessão, sem duplicar a captura/telemetria persistente. Dar nome próprio aos botões de fechar abas, separados do seletor. Manter fila de entrada corrigida intacta e evitar regiões live que anunciem centenas de linhas continuamente.

**Critérios de aceite:** resultado de `pwd`/echo está consultável via acessibilidade; alternar sessões não mistura saídas; leitor de tela distingue abas e fechar; conteúdo do terminal não passa a ser logado ou enviado a modelos por esta melhoria.

**Testes a adicionar:** DOM/renderização de transcript, isolamento entre sessões, limite de buffer e controles de teclado; regressão da fila de entrada existente. Verificação nativa com AX/VoiceOver complementa teste de DOM.

**Validação de QA:** dois terminais em projeto sintético, executar marcadores diferentes, alternar e ler saída por AX/VoiceOver; gerar saída longa e verificar navegação sem travamento. Não inserir secrets.

## Domínio 11 Percepção do dispositivo e gravação

### DEV-01 Consultar permissões reais do dispositivo sem pedir acesso

**Classificação:** C · P2. **Dependências de entrada:** Nenhuma.

**Origem:** HL-11.

**Detalhamento técnico:** alinhar `src/server/lilka/tools/outbound/tools/system/computer-use/permissions/system-permission.check.ts`, `computer-use.tools.ts`, `src/client/lilka/electron/main.ts` e `src/client/lilka/features/console/views/SettingsView/tabs/ComputerUseTab.tsx`. Fonte de verdade é processo desktop autorizado; retorno por capacidade com estado granted/denied/not-determined/restricted/unsupported/unknown conforme plataforma e API disponível, origem e momento da observação. Separar autorização de app/session do consentimento macOS. Falha de bridge retorna unknown com razão, nunca granted. Guidance permanece campo separado. Tool e UI consomem contrato comum; não abrir configurações nem pedir OS permission como efeito implícito de check.

**Critérios de aceite:** check não se limita a orientação; estados observados coincidem com UI; unsupported/unknown não viram denied ou consentimento concedido; acesso por sessão continua limitado ao app autorizado.

**Testes a adicionar:** contrato/schema e provider por estado; IPC ausente/timeout; Linux/Windows unsupported; autorização por app independente do estado OS; ausência de efeito colateral em check.

**Validação de QA:** instalação desktop em ambiente controlado com estados previamente conhecidos, conferir check/UI; revogar só permissões da fixture quando autorizado. Na máquina pessoal não mudar permissões amplas. Registrar leitura real separada de inferência.

### DEV-02 Diagnosticar e recuperar falha de leitura de acessibilidade

**Classificação:** I · P1. **Dependências de entrada:** DEV-01 e EVT-01.

**Origem:** HL-12.

**Detalhamento técnico:** `src/server/lilka/tools/outbound/tools/system/computer-use/perception/mac-accessibility.provider.ts`, `perception.service.ts`, `types.ts`, `computer-use.tools.ts`: reproduzir primeiro o timeout Calculator em fixture; distinguir timeout, app inexistente, falta de permissão observada, subprocess exit e bridge/native indisponível. Preservar código, duração e stderr limitado/redigido; não devolver comando osascript inteiro como mensagem. Resultado semântico deve chegar ao journal/UI, em integração com domínio de execução. Aplicar prazo/cancelamento por processo e garantir cleanup de subprocess; não elevar timeout arbitrariamente como única correção. Se origem exigir mudança de provider, manter semântica app-scoped e evidência comparativa.

**Critérios de aceite:** Calculator abre e árvore chega dentro de orçamento definido no diagnóstico, ou erro tipado acionável sem falso sucesso; timeout cancela subprocess e não deixa execução ativa; negar permissão não aciona captura alternativa ou ampliação automática de escopo.

**Testes a adicionar:** provider simulado para timeout/exit/stderr truncado/app ausente, cancelamento e cleanup; integração tool→journal preservando erro; smoke macOS Calculator/fixture AX com autorização mínima, mais teste negativo negado.

**Validação de QA:** grant session somente Calculator, open→AX→identificar controle e ação inofensiva de cálculo se autorizada; repetir timeout controlado e verificar orientação/retry. Evidência inclui estado OS observado, duração e resultado efetivo. Não afirmar causa de permissão sem prova.


**Gate funcional:** erro estruturado encerra apenas a melhoria de diagnóstico. O bloqueio de leitura AX permanece aberto até smoke real do app suportado produzir árvore utilizável e ação inofensiva verificável; uma incompatibilidade exige decisão explícita de suporte, sem declarar funcionamento completo.

### DEV-03 Diagnosticar ausência de fontes e recuperar gravação

**Classificação:** C · P2. **Dependências de entrada:** DEV-01.

**Origem:** SHELL-05.

**Detalhamento técnico:** `src/client/lilka/features/projects/components/RecordingSetupModal.tsx`, `src/client/lilka/features/projects/hooks/useRecordingSession.ts` e `src/client/lilka/electron/main.ts` (desktopCapturer): separar enumeração vazia de erro, suporte ausente e permissão observada; ação Retry e ação explícita de abrir configuração quando aplicável. Revalidar após retorno à janela. Microfone permanece capacidade separada, sem sugerir que corrige ausência de tela. Não habilitar Start com fonte inválida.

**Critérios de aceite:** zero fontes tem explicação baseada em estado real; reenumeração bem-sucedida permite selecionar fonte; cancelar não inicia gravação; falha de enumeração não aparenta lista vazia normal; nenhum consentimento concedido implicitamente.

**Testes a adicionar:** DOM para vazio/negado/unknown/erro/sucesso após retry; contrato IPC enumeração; smoke iniciar/parar gravação curta de janela sintética com metadados/arquivo válidos e cancelamento sem arquivo.

**Validação de QA:** ambiente DEV com fonte de teste e permissão explícita, gravar apenas janela sintética e verificar playback; testar cancelamento e perda de fonte. Ambiente pessoal sem permissão continua cobertura de estado bloqueado, não falha funcional presumida.

## Domínio 12 Cloud planos e validação remota

### CLD-01 Distinguir planos, secrets locais e pré-requisitos remotos

**Classificação:** C · P2. **Dependências de entrada:** Nenhuma.

**Origem:** SHELL-02, SHELL-03.

**Detalhamento técnico:** `src/client/lilka/features/projects/harness/sections/HarnessSubscriptionContent.tsx`, `ManagedProjectSecretsPanel.tsx`, `HarnessTriggersContent.tsx` e `src/client/lilka/i18n/{en,pt,es}.ts`: nomes distintos para secrets locais versus gerenciados/compartilhados; estado de administração remota, plano, organização e vínculo de projeto independentes. Evitar reusar mensagem de Team secrets em cloud/webhooks; sync local .agents não é instrução de link remoto. CTA só para fluxo realmente implementado; indisponibilidade deve apontar requisito exato sem compra automática.

**Critérios de aceite:** Free permite entender/criar secrets locais sem aviso contraditório; cloud não vinculado explica estado e caminho correto; falta de role/plano/login tem mensagens próprias; organização conectada continua conectada após reload; valores locais nunca aparecem na explicação do plano.

**Testes a adicionar:** matriz de renderização por plano/link/role/login; teste de regressão para .agents sync não implicar vínculo remoto; integração contratos de capacidade servidor/UI e mensagens de tradução.

**Validação de QA:** fixture Free e fixture DEV com entitlement/link autorizado; navegar Subscription→Secrets→Triggers; conferir CTA e erro com link ausente. Não comprar plano, transportar credencial real ou criar recurso compartilhado de produção.

### CLD-02 Validar cadeia cloud a partir do desktop em fixture autorizada

**Classificação:** V · P2. **Dependências de entrada:** CLD-01; organização/projeto/role/entitlement DEV autorizados.

**Origem:** lacuna final de cobertura: projeto Free sem remoteId impediu deploy/secret transport/UI de worker neste estado; conexão remota corrigida em SHELL-04 não prova essas operações. Evidência de servidor da rodada anterior é camada distinta.

**Detalhamento técnico:** provisionar fixture DEV temporária de organização/role/entitlement e projeto remoto pelos caminhos suportados, via Access Broker para acesso externo. Executar desktop→tools→servidor→worker→resultado UI com payload e secret sintéticos; registrar SHA/versão, tenant e IDs sem valores secretos. Testar role insuficiente, plano sem entitlement, secret ausente/rotacionado e worker indisponível. Só abrir tarefa corretiva de código após falha reproduzida e camada localizada; não alterar plano real para obter prova.

**Critérios de aceite:** cadeia correlacionável de execução bem-sucedida e negativa; isolamento cross-tenant demonstrado; segredo não aparece em logs/artifact/erro; revogar fixture impede novos usos e recursos temporários são removidos pelo fluxo autorizado, sem tocar credenciais locais.

**Testes a adicionar ou estender:** integração schema/serialização/entitlements/tenant do transporte e worker, testes de falha/retry/idempotência conforme contrato vigente, e smoke UI com fixture DEV. Reutilizar cobertura existente quando equivalente em vez de duplicar suite.

**Validação de QA:** evidência separada para runtime instalado, API, fila, execução worker e resultado UI. Sem fixture autorizada disponível, gate fica explicitamente pendente; não classificar serviço como defeituoso ou considerar HTTP200 prova e2e.

## Domínio 13 Consistência de idioma e diagnóstico de áudio

### QUA-01 Localizar mensagens e metadados nativos de forma consistente

**Classificação:** C · P3. **Dependências de entrada:** EVT-01 para códigos e erros estruturados.

**Origem:** UI-LOCALE-01. Interface English mostrou descrições nativas e erros de sistema em português.

**Detalhamento técnico:** localizar pontos nativos de Appearance, Usage e provider error com `src/client/lilka/i18n/{en,pt,es}.ts` e `src/server/shared/i18n/server-message-catalog.ts`. Transportar código de domínio e parâmetros seguros, usando o locale do principal/interface para apresentação. Não traduzir IDs, nomes personalizados, conteúdo do usuário nem resposta do LLM automaticamente. Metadados nativos devem guardar chave/descrição localizável; evitar persistir tradução de uma conta como texto global compartilhado.

**Critérios de aceite:** todos os textos nativos dos casos reproduzidos acompanham English/PT/ES selecionado; erros preservam código técnico; troca de idioma não altera conteúdo/configurações; ausência de tradução usa fallback consistente, não chave crua; idioma de uma conta não muda o de outra.

**Testes a adicionar:** componentes de Appearance/Usage/provider com cada locale, erro estruturado e interpolação; catálogo de chaves usadas; integração com duas contas/idiomas e regressão preservando conteúdo personalizado. Não escrever testes de tradução que apenas espelhem constantes.

**Validação de QA:** abrir superfícies reproduzidas e provocar serviço local indisponível em fixture; alternar idioma e conferir rótulo, metadado e erro. Restaurar idioma original, sem alterar credenciais nem provider real.

### QUA-02 Distinguir falha de transporte e dependência de transcrição

**Classificação:** C · P2. **Dependências de entrada:** Nenhuma.

**Origem/prioridade:** remanescente TRANSCRIPTION-01, P2. URL já corrigida, não duplicar patch.

**Detalhamento técnico:** `src/client/lilka/features/console/views/SettingsView/tabs/TranscriptionTab.tsx`, `src/client/lilka/features/chat/components/ChatComposer/ChatComposer.tsx`, helper `src/client/lilka/config.ts`. Health deve modelar carregando/disponível/dependência ausente/servidor inacessível com Retestar. Só recomendar instalação quando health responder explicitamente ausência. Cobrir POST composer em origem file://+porta dinâmica com fixture de áudio sintético, sem exigir microfone nem novo modelo.

**Critérios de aceite:** servidor parado não vira missing ffmpeg+Whisper; falha e recuperação funcionam sem reabrir tela; áudio sintético segue para origin do sidecar e feedback de envio é coerente; não baixa modelo ou solicita microfone implicitamente.

**Testes a adicionar:** networkerror/HTTPerror/ffmpegfalse/whisperfalse/true health; POST dynamicorigin e multipart real; timeout/cancelamento e erro de transcrição. Reutilizar desktop-config já existente.

**Validação de QA:** Transcription antes/depois de fixture offline, Retestar; composer com importação de arquivo de áudio se UI suportar. Se composer só aceitar mic, validar POST com integração local e registrar microfone como cobertura pendente por consentimento, sem pedir captura pessoal para cumprir teste.


## Lacunas de cobertura sem defeito confirmado

MCP HTTP/SSE, upgrade/rollback/remoção de plugin, persistência de cookies após restart e deep links/update/recovery não receberam prova completa nesta sessão. Permanecem registrados como cobertura pendente, não como defeitos ou tarefas de implementação presumidas. Antes de declarar cobertura total, selecionar fixtures e caminhos suportados, executar testes de sucesso/erro e registrar evidência. Updates desabilitados por configuração do ambiente não autorizam habilitação ou alteração de política.

## Fechamento do plano e critérios de conclusão

A execução deve manter checklist por task com implementação, testes, QA e evidência de aceite separados. Uma correção não fecha automaticamente seu domínio: por exemplo, consertar ingestão não prova upload; bloquear subagents incompatíveis não comprova spawn; retornar cancelled por send_task não comprova interrupção; visualizar uma contagem zero não comprova medição.

Ao concluir cada lote, repetir smoke de login preservado, criação de projeto, chat real, agência linear/paralela/subagência, browser A/B, binding de skill e recuperação Knowledge para detectar efeitos colaterais. Só repetir a suíte ampliada quando houver mudanças, falhas ou dependências que justifiquem; não contar somas inferidas de testes como execução integrada.

A tarefa V CLD-02 e os caminhos que exigem runtime/permissão/entitlement indisponível devem continuar bloqueados com requisito exato. Não aprovar o app inteiro com base em testes parciais. Produzir relatório final apenas de pendências restantes, critérios satisfeitos e riscos concretos; não converter decisões futuras de Office em trabalho autorizado desta rodada.
