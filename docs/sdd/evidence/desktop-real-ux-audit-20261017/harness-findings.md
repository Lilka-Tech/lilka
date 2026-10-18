# Achados — agentes, agências e execução do harness

## H-F01 — Assistente padrão aceita envio sem engine utilizável

- Gravidade: alta; bloqueia primeira conversa após criar projeto.
- Reprodução: projeto `QA Desktop 20261017 A` → Work → manter `lilkagent` selecionado → enviar pedido sintético de resposta textual.
- Observado na UI: `No configured provider could complete generation. Agent d8e48d99-6dcb-4d01-bd68-b12763771626 has no model configured`.
- Evidência: conversa `33986066-5a1c-4c4a-a7e6-b84efc0d3838`, projeto `0878414c-0e27-4d96-b7b5-0c7bfbbf7fba`; inspeção AX desktop em 17/10/2026. Nenhuma geração real ocorreu nessa tentativa.
- Impacto: usuário só descobre configuração ausente depois de criar conversa e enviar mensagem. O overview do agente afirma que modelo vazio não significa ausência de capacidade, mas não oferece diagnóstico prévio do caso efetivo.
- Oportunidade: validar disponibilidade efetiva antes do envio e oferecer configuração contextual sem perder a mensagem.

## H-F02 — Agente criado no Workshop do projeto não fica disponível no chat

- Gravidade: alta; bloqueia usar pela UI um agente recém-criado.
- Reprodução: Harness do projeto QA → Workshop → Agents → Create Agent → nome `QA20261017 Harness Echo`, backend LLM, modelo Lilka Free → Create → Open project chat → abrir seletor de agente.
- Observado: novo agente aparece no Workshop com modelo salvo, mas seletor do chat contém somente `lilkagent`. Resources → Linked agents continua com `1`, somente `lilkagent`. Menu do novo agente oferece apenas Delete; página Linked agents oferece apenas Unlink.
- Evidência: agente `ca1ef0bd-24d1-43f4-9f5c-1c40009e8a77`; navegação AX entre Workshop, Work e Resources. Fonte de apoio: chat consome `scope.linkedAgents`, enquanto a listagem de recursos não oferece vínculo.
- Impacto: criação transmite sucesso, porém não disponibiliza execução em conversa; não foi encontrado caminho UI para vincular o agente criado ao próprio projeto.
- Oportunidade: vincular automaticamente ao criar/importar no projeto e oferecer controle explícito de vínculo para recuperação.

### Estado e limite de H-F02

Console → Intelligence mostrou o agente recém-criado em `NO PROJECT / Global · no project`. Depois de atribuí-lo a uma etapa da agência QA e navegar para fora/voltar, Resources passou a mostrá-lo em `Linked agents 2` e o seletor do chat passou a oferecê-lo. Esse caminho indireto permitiu prosseguir. O mesmo comportamento foi reproduzido no projeto B antes do workaround. A captura de metadados ocorreu depois de atribuir a etapa; portanto ainda falta distinguir atualização tardia do cache de diferença do renderer instalado. A fonte atual cria o vínculo, mas o diálogo invalida as listas de agentes e não o contexto ativo do projeto.

## H-F03 — Execução de agência exige Git apenas depois de clicar Run

- Gravidade: alta para projetos sem repositório; bloqueia agência textual sintética.
- Reprodução: criar agência `QA20261017 Linear` no projeto QA sem Git; adicionar etapa atribuída ao agente QA; Open execution → New task → texto sintético → Run.
- Observado na UI: `The project has no Git repositories.` A tarefa não começa. Advanced options expõe apenas início normal/dependência e coluna inicial, sem esclarecer esse requisito.
- Evidência: agência `c29c3d8d-4c38-4cd2-8cbf-11ec04e45670`, URL Work `?view=agencies&agency=c29c3d8d-4c38-4cd2-8cbf-11ec04e45670`.
- Impacto: agência de processamento textual requer recurso de desenvolvimento não explicado no fluxo de criação. A UI permite configurar e tentar executar antes de apresentar o requisito.
- Oportunidade: tornar Git opcional quando a execução não precisa de worktree ou explicar/preparar esse pré-requisito antes do Run.

## H-F04 — Ajuda de injeção contradiz os controles salvos

- Gravidade: baixa; orientação inconsistente sobre contexto.
- Reprodução: novo agente QA → Identity → Context injection.
- Observado: descrição `Both are off by default.`; controles `Inject SKILL.md directly` e `Inject Knowledge Labs semantically` aparecem ambos `on` no agente recém-criado.
- Evidência: AX da identidade do agente QA, sem alteração dos dois controles durante a auditoria.
- Impacto: usuário não consegue antecipar consumo/contexto padrão a partir da orientação da interface.
- Oportunidade: alinhar texto e defaults efetivos, distinguindo configuração inicial e herdada.

## H-F05 — Projeto criado após OAuth não possui proprietário para autorizar hooks

- Gravidade: bloqueante; impede configuração de hooks de projeto/agente na auditoria.
- Reprodução UI observada pelo agente responsável por hooks: novo projeto QA criado após OAuth → Settings → Hooks → erro `HOOK_OWNER_FORBIDDEN`.
- Evidência independente: projeto QA `0878414c-0e27-4d96-b7b5-0c7bfbbf7fba` tem `ownerId=NULL`, `remoteId=NULL`; contexto desktop usa conta ativa, mas criação do projeto não recebia esse contexto nem gravava proprietário. O guard exige proprietário correspondente e corretamente rejeita essa combinação. Diagnóstico detalhado em `output/desktop-real-ux-audit-20261017/hook-owner-independent-diagnosis.md`.
- Impacto: login/criação/edição de hooks possuem contratos incompatíveis, bloqueando recursos solicitados mesmo para quem criou o projeto.
- Exceção de correção bloqueante autorizada pelo coordenador: `createProject` passa o ator confiável do contexto como argumento interno ao use case e persiste `ownerId`. Input público não aceita proprietário; ausência de contexto é rejeitada. Guard e projetos existentes permanecem inalterados; não houve atribuição em massa ou edição direta do DB.
- Validação da correção em fonte: `bun test test/integration/server/lilka/hooks/hook-configuration-api.integration.test.ts test/unit/server/lilka/modules/projects/domain/create-project.property.test.ts test/unit/server/lilka/modules/projects/domain/create-project-validation.property.test.ts` → 28 testes passaram, 1568 assertions. Inclui criação→persistência SQLite→hook permitido para proprietário e negado a outro ator, tentativa de spoof por input, ausência de contexto e compatibilidade de chamadas internas ownerless.
- Reteste no desktop: runtime reconstruído e atualizado com backup do arquivo anterior; sessão OAuth e projeto A permaneceram disponíveis após reabrir. Novo projeto B `da22e2ec-6557-45e1-b23e-f27c5deabd67` criado pela UI. Settings → Hooks exibiu o editor completo sem `HOOK_OWNER_FORBIDDEN`, confirmado pelo responsável por hooks. A execução de ações ainda está em avaliação. O projeto A existente permanece sem migração, portanto o defeito legado continua uma pendência.

## H-F06 — Hook pessoal oferece agentes de projeto que o servidor rejeita

- Gravidade: média; bloqueia salvar a opção oferecida, com alternativa de agente ou script global.
- Reprodução UI observada pelo agente responsável por hooks: hook pessoal → escolher agente QA pertencente ao projeto → validação/salvamento retorna `HOOK_REFERENCE_UNAVAILABLE`.
- Evidência independente de contrato: `ScopedHookConfiguration.useHookActionOptions` oferece todos os agentes quando o owner é user, com comentário `User Hooks have no project restriction`; `HookConfigurationService.assertAgentReference` resolve projectIdNULL para owneruser e rejeita agentes com scopeProjectId não nulo. O agente QA possui escopo de projeto corretamente persistido.
- Impacto: UI oferece seleção inexequível e não explica a restrição antes da tentativa. Isso é independente do defeito de owner do projeto; corrigir owner não torna um agente de projeto válido para hook pessoal.
- Oportunidade: alinhar opções e explicação ao contrato de escopo; disponibilizar agentes globais ou scripts globais para hooks pessoais. Preservar o guard que impede execução de recurso de projeto fora do contexto correspondente.
- Ação: nenhuma alteração adicional aplicada; alternativa de fixture global encaminhada ao coordenador. Não ampliar autorização do servidor como correção de UI.

## H-F07 — Hook autorreferente salva, mas falha com diagnóstico incorreto na conversa

- Gravidade: média; interrompe a conversa e orienta reparo inadequado.
- Reprodução UI pelo responsável por hooks: no agente QA B `86c42f7a-86cc-44dc-986e-87d43436682f`, salvar hook `user_message_before` com açãoagent que referencia esse próprio agente; enviar mensagem.
- Observado na UI: mensagem afirma que o hook referencia agente/agência/tool/script inexistente ou pertencente a outro projeto. O editor havia permitido salvar a configuração.
- Evidência independente: conversa `3aef63fb-7a56-462f-a0ec-15f18284ebbc`, run `d5dc11a5-4563-44d3-a657-a3506d0f8b1f`, erro persistido `HOOK_AGENT_RECURSION`. A referência existe e pertence ao projeto correto; executor rejeita target já contido no caminho de ações.
- Impacto: usuário procura referência quebrada quando precisa remover uma chamada recursiva; falha de configuração detectável só aparece ao executar a conversa.
- Oportunidade: rejeitar autorreferência detectável na validação do editor e apresentar diagnóstico específico de recursão no runtime.
- Continuidade: desativar autorreferência permitiu executar hookscript de projeto. Nenhuma mudança no guard de recursão foi aplicada.

## H-F08 — Tool descoberta do Work Browser perde o projeto confiável

- Gravidade: bloqueante; impede navegação agêntica real.
- Reprodução UI pelo responsável browser: agente QA Cursor com 10 tools Work Browser, projeto A ativo e browser aberto → pedir descoberta e `execute_tool` de `work_browser_list_tabs`/`work_browser_list_page_tools`.
- Observado: erro real `Work Browser tools require an active project workspace`, código `TOOL_EXECUTION_ERROR`; agente não consegue ler as abas do próprio projeto.
- Evidência independente: conversa `0f62cbab-c002-4acb-8fdb-87cd0aa21421`, trace `e3051c71-6951-4106-979e-622062ad22f5`. Journal registra chamadas dos proxies, mas `tool.call.completed` expõe `{success:true}`; isso isoladamente não prova sucesso do browser. Responsável browser observou a falha real recebida pelo agente.
- Causa em fonte: `ToolDiscoveryService.execute` encaminhava executionScope ao WorkspaceToolDispatcher, mas omitía o terceiro argumento ao executar ferramentas de outros grupos. Work Browser pertence ao grupo `work_browser` e exige projectId do scope.
- Exceção de correção bloqueante autorizada: passar scope confiável ao executor direto e remover `__activeProjectId` fornecido como argumento de tool do browser, preservando autoridade do contexto e permissões. Nenhum fallback para outro projeto.
- Testes focados: 45 passaram, 94 assertions. Incluem browser realprovider com portfixture, projeto A preservado diante de argumento oculto B, ausência de contexto negada e permissão negada. Reteste após atualizar runtime: conversa `96f13086-75bc-4de5-91fa-fce8489805d0` executou listagem, navegação, snapshots e screenshot. Após recarga e referência interativa fresca antes de cada ação, o agente preencheu e salvou `QA-A-AGENT-20261017`; a própria UI da fixture confirmou cookie e localStorage com esse marcador. O defeito separado de referências antigas permanece no artefato browser, sem correção nesta etapa.

## H-F09 — update_step rejeita metadado interno injetado pelo harness

- Gravidade: bloqueante para configuração agêntica do fluxo.
- Reprodução UI: conceder somente `update_step` ao agente QA; chat pede atualizar a saída do grupo paralelo QA para seu terminal existente. O agente descobre schema e chama `execute_tool` com `id` e `allowedNextStepIds` válidos.
- Observado na conversa `faa0a362-fe6a-4664-9b72-0a196a20c022`: `WORKSPACE_TOOL_EXECUTION_ERROR`, `unrecognized_keys — Unrecognized key: "__activeMemoryPrincipal"`. O agente não enviou esse campo, não alterou o step e informou a falha.
- Causa: WorkspaceToolDispatcher injeta identidade confiável; StepTools retira quatro campos internos antes de validar schema estrito, mas omitia a retirada de `__activeMemoryPrincipal`.
- Exceção de correção bloqueante: retirar esse metadado da entrada pública validada, mantendo contexto separado e schema estrito. Não foi ampliado o schema nem relaxada a checagem de projeto.
- Validação focada: 6 testes passaram, 16 assertions; teste atravessa dispatcher e wrapper, verifica sucesso com principal confiável, ausência do principal no input do usecase, rejeição de campo público desconhecido e rejeição de projeto estrangeiro.
- Limite: reteste na UI instalada depende da atualização coordenada do runtime; não declarado resolvido ponta a ponta neste registro.

### Reteste de H-F09

Após atualização coordenada do runtime, mesma conversa `faa0a362-fe6a-4664-9b72-0a196a20c022` executou `update_step` com `success:true`, entitystep, actionupdated. A conexão criada foi usada pela tarefa paralela real `07635d8c-c832-485f-84c5-2920fb8884d3`, concluída com ambos resultados. Bloqueio de atualização de etapa foi resolvido ponta a ponta para esse fluxo.

## H-F10 — Progresso ao vivo duplica etapas e mostra erro em execução concluída

- Gravidade: média; dificulta interpretar resultado e diagnosticar execução paralela.
- Reprodução: executar `QA20261017 Parallel` com dois branches reais e abrir Task details → Live execution após concluir.
- Observado: status `completed`, banner `Run completed` e output com ambos marcadores corretos; feed mostra STEP started/completed repetidos e duas linhas `ERROR Run error` em Main flow.
- Evidência: tarefa `07635d8c-c832-485f-84c5-2920fb8884d3`, trace `9c7faf7d-a864-47d7-93a8-e828e140ca00`. Journal persistido tem um par started/completed para cada branch/grupo/terminal e nenhum evento de erro; os branches começaram separados por3ms e concluíram com resultados distintos.
- Impacto: usuário não distingue falha real de falha do feed e pode repetir uma tarefa já concluída.
- Oportunidade: deduplicar replay/live por identidade de evento e alinhar mensagem de erro ao estado/evidência persistida.

## H-F11 — Agente executado na subagência relata que a delegação não aconteceu

- Gravidade: média; relato contradiz o runtime e confunde verificação do usuário.
- Reprodução: agência mãe QA Parent contém stepSubagency apontando QA Linear; iniciar tarefa pedindo delegar à filha, aguardar resultado e concluir.
- Observado: UI mostra `Subagency · QA20261017 Linear`, pai completed em17.3s e marker; resposta do agente filho afirma que não conseguiu delegar para agência filha, pois só enxerga terminais Finalizado/falha, e diz que o resultado veio da própria etapa.
- Evidência: task `79b409f8-3fa1-45fb-bbab-78e716be943b`; journal trace `abeebe99-d8c3-4f50-ac15-b0bd5687e9e4` comprova execução da etapa filha `82c56f43-8af3-40eb-bf0e-a9ce95248f7f`, terminal filha `796cdf22...`, retorno ao pai `f169603b...` e terminal pai `4b8b92c9...`.
- Interpretação: instrução do pai sobre delegar foi reapresentada ao filho sem distinção de papel suficiente; filho interpreta como necessidade de nova delegação. Não é prova de falha em executar a subagência, mas falha de clareza/contexto e relato.
- Oportunidade: explicitar ao filho que a delegação do pai já ocorreu e separar objetivo original, responsabilidade local e retorno esperado; ao usuário, apresentar proveniência da saída por executor/etapa.

## H-F12 — Permissão de subagents oferecida ao ACP falha por contexto de execução ausente

- Gravidade: alta para delegação; não há backend nativo compatível já configurado como alternativa nesta instalação.
- Reprodução: agente QA Cursor → Capabilities → selecionar `spawn_subagent`, `spawn_subagent_team`, `submit_result`; chat pede descoberta e execução real do time, sem simular resultados.
- Observado: ferramenta descoberta, tentativa via execute_tool retorna `Subagent tool "spawn_subagent_team" requires discovery execution context`. Agente informa que nenhum worker foi criado.
- Evidência: conversa `d75bcc40-9118-4402-8d83-b390cf4ee723`; UI permite selecionar permissões e descreve runtime como conditional/mcp, mas não esclarece incompatibilidade efetiva. Journal confirma chamada search_tools e execute_tool; não há prova de subagents executados.
- Apoio em fonte: caminho ACP workspace monta toolset sem subagentDiscovery; childRuntimeModel também rejeita engine externo ACP. Agência linear/parallel/subagency executada via Cursor não substitui teste de subagents.
- Impacto: usuário consegue configurar e descobrir uma capacidade que não executa nesse backend; precisa descobrir a limitação por erro técnico.
- Oportunidade: explicitar compatibilidade por backend antes da seleção/execução e fornecer diagnóstico de recurso necessário. Não remover guard ou simular delegação para declarar teste aprovado.

## H-F13 — Hook stop deixa trace running e sem vínculo com a conversa após erro terminal

- Gravidade: média; rastreabilidade e monitoramento inconsistentes.
- Reprodução UI pelo responsável por hooks: hookscript falha com política stop, bloqueando a conversa antes de enviar pedido ao modelo.
- Evidência independente: conversa `19e444f4-eba3-41d4-925c-93413e282a78`, run `d75d94a5-8770-4ca6-bb3a-91f8a96278ca` terminal `error`, `HOOK_PROCESS_NON_ZERO_EXIT`, completedAt `2026-10-17T22:23:35.456Z`. Trace associado pelo generationRunId `7a6af4b0-b606-46e8-9230-b042bdad04a3` permanece `running`, com conversationIdNULL.
- Verificação temporal: observado às22:25:33Z e confirmado por nova leitura às22:26:00Z, mais de2min após o erro terminal. Trace contém hook.action.started/failed com executor script e failurePolicy stop, sem eventos model.request.
- Impacto: consulta de histórico por conversa pode omitir a falha de hook, enquanto consulta de execução sugere trabalho ainda ativo após a conversa encerrar.
- Oportunidade: terminalizar e vincular o trace mesmo quando o preturnhook falha antes de aceitar/persistir a mensagem; preservar causa de falha e política aplicada.
- Ação: sem patch, pois política stop funcionou e política continue permitiu seguir a auditoria. Não declarar este trace como processo real ainda executando apenas pelo status inconsistente.


## H-F14 — Execução ativa de agência não oferece Cancel/Stop no fluxo Work

- Prioridade P1; controle de execução e recuperação.
- Reprodução real: projeto A → Agency tasks → QA20261017 Linear → Create task → Run; abrir card ativo e inspecionar Agent actions e Live execution.
- Evidência UI: tarefa `b841fe30-42f5-4f09-b9b4-713421d1aca8`, marcador QA_CANCEL_AGENCY_20261017, mostrou status running. Cabeçalho expôs Archive task, Delete task e Close task history; aba Live execution mostrou Running live sem ação de interrupção. Screenshot e AX concordaram. O card no DAG abre o mesmo histórico.
- Apoio em fonte: AgencyKanbanMonitorPane passa onOpenExecution ao DAG; AgencyTaskHistoryModal expõe archive/delete, sem cancelamento da execução. Outros componentes antigos têm onCancel, o que não prova acesso no fluxo atual.
- Impacto: usuário não encontra como interromper trabalho em andamento no fluxo principal. Archive/Delete não são alternativas equivalentes; nenhuma exclusão foi executada.
- Limite: cancelamento backend não foi testado por uma API alternativa nem declarado funcional. O teste não prova ausência em toda rota antiga; prova a lacuna no fluxo Work inspecionado. A tarefa encerrou pelo próprio agente com send_task/rótulo cancelado. UI mostrou ignored/skipped e fluxo Failed; metadados posteriores mostraram cancelled. Isso não prova uma interrupção solicitada pelo usuário e não foi contado como PASS H08.
- Oportunidade: oferecer Cancel/Stop visível e acessível para queued/running, confirmar estado terminal e atualizar DAG/histórico com o mesmo resultado.
