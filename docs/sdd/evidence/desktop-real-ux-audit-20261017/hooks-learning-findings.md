# Achados de hooks, memória e aprendizado — desktop real, 2026-10-17

## HL-01 — P1 — Hooks do projeto bloqueados por `HOOK_OWNER_FORBIDDEN`

**Reprodução:** na instalação `/Applications/Lilka.app`, autenticado pela conta pessoal autorizada, abrir projeto `QA Desktop 20261017 A` (`0878414c-0e27-4d96-b7b5-0c7bfbbf7fba`) → menu projeto → Harness → Settings → Hooks.

**Evidência UI:** página mostra `Project Hooks`, `Project hooks compose with visible User defaults and never copy them.`, `Inherited: user`; após `Loading Hook definitions…`, termina com `HOOK_OWNER_FORBIDDEN`. Não há editor, explicação de permissão nem ação para recuperação. Screenshot capturada pelo CUA em 17/10 ~18:48 BRT; URL hash `/projects/0878414c-0e27-4d96-b7b5-0c7bfbbf7fba/harness/settings/hooks`.

**Impacto:** impede criar/testar hooks de projeto e validar herança, script de skill e comandos através do fluxo normal. O mesmo projeto permite criar skills e memória. Causa de autorização ainda em diagnóstico pelo coordenador; não se presume que relaxar o guard seja solução.

**Melhoria:** corrigir a resolução de proprietário/principal e apresentar erro acionável sem expor somente código interno.

## HL-02 — P2 — Crônicas exigem modelo configurado sem oferecer caminho de configuração

**Reprodução:** projeto QA → Resources → Memories → marcar consentimento de processamento de evidências → ligar Chronicles.

**Evidência UI:** operação mantém toggle `off` e mostra `Configure a tool-capable model for Publicar Chronicles` com única ação `Reload / retry`. Engine é `Default project memory engine · v2`, enabled; seção `Model and resource requirements` apresenta JSON com `modelRef: null` e referências UUID de agência. Nenhuma ação contextual leva ao agente/agência/modelo necessário.

**Impacto:** usuário fica sem conseguir habilitar recurso anunciado e precisa descobrir sozinho onde configurar uma agência interna. Repetir reload não resolve ausência de modelo. Execução real de crônicas permanece sem prova.

**Melhoria:** apresentar requisito pelo nome, seleção/atalho para configuração compatível e revalidar automaticamente ao retornar; evitar JSON como orientação principal.

## HL-03 — P3 — Autoria de scripts de skill exige manifesto JSON e ordem manual de arquivos

**Reprodução:** Resources → Skills → New → criar `QA20261017 Hook Marker` → Skill files. Para registrar comando é necessário adicionar scripts individualmente e editar `manifest.json` como texto.

**Evidência UI:** skill nasce com `manifest.json` e `SKILL.md`. Painel oferece apenas caminho/conteúdo/Add file e editor cru. Salvar manifesto referenciando `scripts/marker.sh` antes de adicionar arquivo devolve `Skill script entrypoint does not exist: scripts/marker.sh`. Não há assistente de comando/script, importação de pasta ou visão de argumentos/efeitos/validação no painel observado. Após adicionar os arquivos e salvar manifesto, skill chega a quatro arquivos.

**Impacto:** configuração de hook-script depende de conhecer contrato JSON e sequência de criação; aumenta custo e erro de autoria.

**Melhoria:** criar/importar pacote por fluxo único e oferecer editor estruturado de scripts com validação ligada aos campos. A rejeição de entrypoint inexistente está correta; a oportunidade é orientar/criar pacote atomicamente.

## HL-04 — P1 — Agente aparece selecionável para hook pessoal, mas é rejeitado ao salvar

**Reprodução:** Profile → Hooks → Before user message → selecionar `QA20261017 Harness Echo` → prompt sintético → Save user Hook.

**Evidência UI:** opção aparece normalmente no dropdown, mas validação retorna `HOOK_REFERENCE_UNAVAILABLE` e `Hook validation failed`; regra não criada. No mesmo agente, Workshop → Hooks retorna `HOOK_OWNER_FORBIDDEN`, assim como hooks do projeto. Diagnóstico de fonte do avaliador harness distingue dois mecanismos: hook pessoal aceita somente agente global, mas o seletor oferece agente de projeto; hook do agente deriva autorização do projeto QA sem proprietário. O guard não deve ser relaxado.

**Impacto:** UI oferece referência inutilizável e o usuário só descobre a incompatibilidade após preencher o formulário; bloqueia teste real de hooks pessoais, por agente e por projeto.

**Melhoria:** corrigir ownership na criação e alinhar opções permitidas com autorização efetiva; explicar motivo de indisponibilidade e recuperação.

## HL-05 — P2 — Texto do cron promete destino agente/conversa que o formulário não permite selecionar

**Reprodução:** projeto QA → Triggers → New trigger → Type Cron.

**Evidência UI:** auxílio mostra `Required for an agency; an agent or conversation is also accepted.`. O destino disponível no formulário é somente `Agency to run`; não há seletor de tipo de destino, agente ou conversa. Cenário salvo para agência QA com expressão `* * * * *`, timezone `America/Sao_Paulo`.

**Impacto:** capacidades anunciadas pelo produto ficam inacessíveis no fluxo observado; usuários que desejam agendar agente ou conversa não conseguem traduzir a orientação em ação.

**Melhoria:** oferecer seleção explícita de destino e seus campos, ou restringir texto às capacidades realmente expostas.

## HL-06 — P3 — Cron ativo não informa próxima ocorrência ou trilha da última execução

**Reprodução:** criar cron QA `* * * * *` em `America/Sao_Paulo`, ativar e salvar; examinar lista, editor e Summary.

**Evidência UI:** status fica `Active` e `Ready to run when the condition is met.`. Nenhuma data/hora calculada de próxima execução, última tentativa, atraso ou link para a execução produzida aparece nessas superfícies. A expressão é validada, mas acompanhamento requer sair para Tasks and runs e procurar manualmente. Após observação, cron foi pausado e confirmação `Will not run while paused.` foi exibida.

**Impacto:** o usuário não consegue diferenciar espera normal, scheduler inativo e falha de execução pela própria configuração. A ausência de tarefa no breve teste não prova falha funcional do scheduler; o problema confirmado é a falta de observabilidade na UI.

**Melhoria:** mostrar próxima ocorrência com timezone, última tentativa/resultado e acesso direto ao run; explicitar se o desktop precisa permanecer ativo.

**Revalidação HL-01:** coordenador corrigiu criação com proprietário autenticado e atualizou runtime. Novo projeto B (`da22e2ec-6557-45e1-b23e-f27c5deabd67`) criado pela UI mostrou editor completo de hooks de projeto e agente; salvar regras de ambos passou. Projeto A legado não foi migrado e seu erro original permanece documentado. Correção não relaxou autorização.

## HL-07 — P2 — Recursão de hook aceita no editor e mensagem runtime aponta referência inexistente

**Reprodução:** no agente QA B, criar hook Before user message tipo Agent apontando para o próprio agente e salvar. Salvar é aceito (`1 owned configuration(s)`). Executar conversa com esse agente.

**Evidência UI:** conversas `3aef63fb-7a56-462f-a0ec-15f18284ebbc` e `5e4b6bc8-341c-45e3-8163-345f7519c77b` mostram `A lifecycle hook references an agent, agency, tool, or script that no longer exists (or belongs to another project). Open the agent’s hooks and fix or remove the broken action, then resend the message.`. Coordenador/harness confirmou diagnóstico runtime `HOOK_AGENT_RECURSION`. Desligar script de projeto não mudou o erro; referência a si mesmo era a causa. O bloqueio de recursão é correto.

**Impacto:** usuário é instruído a procurar recurso apagado/fora do projeto, embora o recurso exista e a configuração tenha sido aceita; retrabalho e diagnóstico enganoso.

**Melhoria:** impedir seleção self na configuração ou rejeitar ao salvar com motivo claro; preservar identificação de recursão na mensagem runtime e fornecer atalho ao hook responsável.

## HL-08 — P2 — Chat Work não oferece inspeção descoberta de execução de hooks

**Reprodução:** criar pela UI skill B com script marcador e hook de projeto Before user message; executar com agente Cursor real no chat Work; procurar ação de inspeção nos controles da conversa, resposta e menu da thread.

**Evidência UI:** a conversa `5986344e-6569-43e6-bdf0-36e265963f0d` responde o marcador injetado, mas não apresenta action status, executor, stdout ou vínculo ao hook que o produziu. Não foi encontrado botão de inspeção no estado de acessibilidade nem no menu visual da thread. Fonte do componente de inspeção indica integração com ConversationDebugger; isso não comprova acesso pelo novo Work observado.

**Corroboração separada:** leitura independente pelo avaliador harness confirma `hook.action.started/completed`, executor `script`, efeito `context.append`, projeto B, evento `user_message_before`, `injectedBytes: 29`, erro nulo. Execução `7597ae40-3187-42b2-99a0-aa5a812b9c22`, ação `4526b3d4-ec03-4f0f-bb59-87a78f48c0eb`, trace `65515189-fb7e-42f4-853d-ec7f27d74d0f`. Stdout não foi persistido diretamente no trace; não se afirma tê-lo inspecionado pela UI.

**Impacto:** usuário comum não consegue verificar quais automações atuaram nem diagnosticar falhas sem investigação técnica fora da interface.

**Melhoria:** expor plano efetivo e execução de hooks no chat Work, por turno, com resultado/erro redigido, timing, origem e link à configuração responsável.

## HL-09 — P2 — Falha de script de hook é apresentada como indisponibilidade dos provedores

**Reprodução:** projeto B → Settings → Hooks → Before user message → script `QA20261017 Hook Scripts B / fail` (stderr marcador sintético, exit7), failure `stop`, ativar/salvar → enviar mensagem ao agente Cursor real.

**Evidência UI:** conversa `19e444f4-eba3-41d4-925c-93413e282a78` termina com `No configured provider could complete generation. HOOK_PROCESS_NON_ZERO_EXIT` e Resend, sem resposta do modelo. O script foi selecionado, salvo e ativado pela UI; falha é intencional e provider previamente comprovado funcional.

**Impacto:** atribui falha de automação local ao provedor LLM e não identifica script, escopo, evento ou saída de erro necessários à correção. Interromper geração pela política stop é comportamento esperado.

**Melhoria:** distinguir falha pré-geração de falha do provider; apresentar hook responsável e stderr redigido, com atalho à configuração. Resend deve comunicar que repetirá a mesma ação configurada.

## HL-10 — P1 — Crônicas exigem curador global cujo runtime não pode ser configurado pelo caminho de UI disponível

**Reprodução:** após erro de modelo em Chronicles, abrir Projects → Console → Intelligence → Chronicle Curator.

**Evidência UI:** detalhe exibe `Read-only catalog. To edit or run, open it or install a copy in a project.`, `Global · no project` e somente `Install in project`. Não há editar Identity/runtime/modelo. O recurso nativo existe sem modelo/ACP configurado; baseline readonly registrou modelId/acpProviderId nulos e sequence vazia. Nenhum outro escopo de history estava ativo e não havia batches.

**Evidência de contrato complementar:** HistoryRouter.configure valida crônicas pela agência global fixa `00000000-0000-4000-8000-000000000103`; instalar clone no projeto não substitui esse vínculo. `update_agent` aceita executionSequence e política de identidade permite runtime nativo, mas o wrapper da tool em chat com projeto nega alvo global por não pertencer ao projeto ativo. A alternativa por agente foi investigada antes de conceder tool; nenhuma proteção foi contornada.

**Impacto:** usuário autenticado consegue tentar habilitar crônicas e recebe exigência de modelo, porém os caminhos visíveis não permitem satisfazer esse requisito. Validação end-to-end de geração de crônica ficou bloqueada por configuração inacessível, não por falta de executor Cursor real.

**Melhoria:** oferecer configuração de runtime do curador global sem permitir alteração da identidade protegida, ou definir binding de curadoria por projeto com UI e tools coerentes. O erro de ativação deve apontar para esse fluxo.

## HL-11 — P2 — Ferramenta de checagem de permissões não retorna o estado real do dispositivo

**Reprodução:** conceder ao agente QA somente computer_check_system_permissions/open_app/get_accessibility_tree/request_app_permission; pedir check seguido de operação restrita à Calculator, sem screenshots ou leitura de outras janelas.

**Evidência UI:** conversa `f8106ecf-cc5e-4e97-b534-d1538c96e623` mostra execução de `execute_tool` com `computer_check_system_permissions`, e o agente recebe orientações genéricas Screen Recording/Accessibility sem estado granted/denied. A primeira resposta interrompeu por não conseguir confirmar acesso. Código do helper confirma retorno de requisitos/guidance, enquanto o estado definitivo reside no processo Electron. Nenhuma nova permissão de sistema foi concedida.

**Impacto:** uma tool apresentada como check não permite ao agente decidir se já pode operar, pedir configuração ou diagnosticar falha. Isso provoca interrupção desnecessária e instruções de setup mesmo quando a autorização pode existir.

**Melhoria:** retornar estado observado, origem da leitura e eventual indisponibilidade separadamente da orientação; expor a mesma informação na página Computer Use. A tentativa segura em app sintético foi autorizada e continuada separadamente; não se presume ausência de permissão pelo texto genérico.

## HL-12 — P1 — Computer Use abre Calculator, mas leitura de acessibilidade falha sem diagnóstico acionável

**Reprodução:** agente QA com quatro ferramentas mínimas, pedir permissão de app `Calculator` somente `session`, abrir Calculator e ler `computer_get_accessibility_tree(appName:"Calculator")`. Não conceder novas permissões macOS, não listar janelas nem capturar telas.

**Evidência UI:** conversa `f8106ecf-cc5e-4e97-b534-d1538c96e623` relata session granted=true, open_app sem erro, e árvore falha com `Command failed: osascript ...`. Detalhes da tool na interface mostram parâmetros e apenas `{ "success": true }`, sem saída diagnóstica completa. Corroboração técnica independente confirma chamadas e duração da árvore 15,18s, compatível com timeout15s do provider; stderr/code/killed não persistidos. Não é possível afirmar que falta permissão ou que nome do app esteja errado.

**Impacto:** fluxo de atuação no desktop fica interrompido após abrir app, e o usuário não consegue distinguir timeout, permissão ausente ou erro do provider. Não houve prova de leitura da árvore nem de cálculo end-to-end.

**Melhoria:** expor motivo estruturado, timeout e estado de permissões observado; apresentar retry/ação corretiva segura. Evitar devolver comando inteiro como substituto do erro real. Nenhuma proteção foi alterada durante o teste.

## HL-13 — P3 — Compartilhamento de histórico exige UUID manual e campos técnicos

**Reprodução:** Profile → My memory → Advanced settings and recovery → Project attribution rules.

**Evidência UI:** instrução `Each rule: projectId (UUID), authorized: true, kind: app/domain/folder, value. Only authorized project links are accepted.`; ação `Authorize project link` depende de consentimento e não oferece um projeto legível no estado inicial. Políticas avançadas expõem limites de bytes como números extensos, além de texto/imagem/retenção agrupados sem fluxo guiado. Capture permaneceu disabled, sem fontes/batches e sem regras criadas.

**Impacto:** usuário precisa conhecer identificador interno e distinguir coleta privada de atribuição/compartilhamento por projeto. Isso aumenta chance de configurar escopo errado ou supor que uma regra de atribuição limita a captura pessoal.

**Melhoria:** selecionar projeto pelo nome, explicar origem/destino e prévia do que será compartilhado; separar escopo de captura de escopo de compartilhamento e usar unidades legíveis.

## HL-14 — P3 — Compress now pode não fazer nada sem explicar elegibilidade

**Reprodução:** abrir conversa QA com somente um turno completo (dois registros) → Context window → Compress now.

**Evidência UI:** botão aceita clique, popover continua sem aviso ou resumo; não informa que o último turno é preservado e não há mensagens elegíveis. Fonte compactNow mantém as duas últimas mensagens e retorna checkpoint existente quando não sobra conteúdo. Depois de criar segundo turno, nova tentativa alterou contagem aproximada145→169 sem confirmação visual do que foi compactado. Execução de hook/checkpoint é corroborada separadamente; não inferida da contagem.

**Impacto:** usuário não sabe distinguir no-op esperado, execução pendente e falha silenciosa. O aumento da estimativa após compactação também exige contexto para ser compreendido.

**Melhoria:** desabilitar ação quando não houver conteúdo elegível com motivo claro; ao terminar, apresentar mensagens resumidas, checkpoint e efeito estimado.

## HL-15 — P1 — Skill pertencente ao projeto é rejeitada ao atribuir ao agente do mesmo projeto

**Reprodução:** projeto B → Workshop → `QA20261017 Hook Echo B` → Capabilities → Skills → selecionar `QA20261017 Hook Scripts B`.

**Evidência UI:** catálogo mostra skill `local · Project · 1bea2c6d`; ação devolve `Could not save the agent's capabilities. Skill "QA20261017 Hook Scripts B" belongs to another project; clone it into this project first`. Toggle volta off. Skill criada pela UI no B e agente criado no B; hook de projeto já executou seu script com sucesso.

**Impacto:** bloqueia comandos de skill pelo agente e sugere clone desnecessário, apesar de escopo correto. Nenhum clone inválido ou relaxamento de autorização foi aplicado. Coordenador investiga correção bloqueante de resolução de escopo.

**Melhoria:** preservar escopo atual do agente durante mutações parciais de skills e alinhar opções oferecidas ao contrato efetivo.

**Revalidação complementar HL-14:** hook pessoal nativo de compressão foi executado com sucesso; trace `c8b27ebf-8fd3-4c2a-b589-81c8d1b2e29f` registra started/completed, sourceScope=user, evento=context_compression_before, executor=transform às23:13:02UTC. Checkpoint `31f2bbe7-378e-4ccb-aa4d-c937d2039764` completed,2fontes, tokens147→110, motivo `conversation-context-window-fallback`, modelCallId nulo. Isso comprova hook pessoal e checkpoint fallback; não resumo gerado por LLM. O problema HL14 é feedback UI, não falha desse hook. Trace órfão com estado running/conversationNULL está consolidado no achado H-F13 do avaliador harness, sem duplicação aqui.

**Diagnóstico complementar HL-15:** coordenador/harness identificou agente criado como scopeTypeglobal com scopeProjectIdB, combinação inconsistente. Não tratar a hipótese inicial de needsCurrent como causa estabelecida. Correção bloqueante está sob coordenação; guard de pertencimento não foi relaxado.

## HL-16 — P2 — Grants de tools Lilka não comunicam capacidades próprias do executor ACP

**Reprodução:** conceder ao QA Cursor apenas tools Lilka de hooks do projeto, sem shell/filesystem, e pedir pela UI configuração usando search_tools/execute_tool, explicitamente `never shell/API/files`.

**Evidência UI:** conversa `3aac241d-2cf8-451e-a526-6be513352e26` mostrou `Session unavailable`/Reconnectsession; após uma reconexão o provider começou `Run Shell` com python3 lendo arquivo de schema das suas próprias ferramentas em `.cursor/.../agent-tools/*.txt`. Avaliador interrompeu pela UI Stop antes de aceitar o fluxo como validação. Não havia conteúdo pessoal no arquivo apontado e nenhum hook do lote foi criado.

**Impacto:** usuário pode supor que desligar ferramentas shell no Lilka remove essa capacidade do executor externo. O provider ainda apresenta ferramentas próprias e pode contrariar a instrução de operar somente via tools Lilka. Não há evidência de bypass de guard do app: a capacidade pode pertencer ao provider por desenho.

**Melhoria:** distinguir permissões Lilka e capacidades nativas do ACP, explicitar o perímetro efetivo e oferecer configuração compatível no executor; preservar na UI origem e resultado real das chamadas. Falha de seguir prompt e status de conexão merecem diagnóstico separado de autorização do app.


**Revalidação final HL-15:** após correção coordenada do runtime, a mesma skill B foi vinculada pela UI ao mesmo agente. Navegar Overview confirmou `1 selected skills 10 selected tools` e `Saved`. Conversa real `e4ebb345-db68-470f-9bc3-57bd1feafb07` descobriu/read_skill manifest e executou `execute_skill_script` marker e fail, sem native Shell observado. Marker retornou stdout esperado; fail retornou `success:false`/`TOOL_EXECUTION_ERROR`. Binding e comandos passaram neste reteste; criação de todas variantes de escopo não foi reexecutada por este avaliador. Skill foi desligada após a prova.

## HL-17 — P2 — Falha semântica de script aparece como sucesso genérico no journal e não dispara On tool error neste caso

**Reprodução:** projeto B → Settings → Hooks → On tool error → criar hook com script marker/continue; no agente QA com skill B vinculada, chamar via `execute_tool` a tool descoberta `execute_skill_script`, scriptName=fail, args={}. Em paralelo, configurar session_start com o mesmo marker. Ambos foram criados e salvos pelo formulário UI.

**Evidência:** conversa real `e4ebb345-db68-470f-9bc3-57bd1feafb07` recebeu falha `success:false`, código `TOOL_EXECUTION_ERROR`, mensagem `Execution error: LILKA_QA_HOOK_EXPECTED_FAILURE_20261017`. A atividade UI de execute_tool mostrou saída genérica `{success:true}`. Trace readonly `b137465f-f192-4ee8-b4be-bd6df5169584`, run `d3c8cbf6-81b8-4224-ae76-3c4d1f1ef5fb`, terminou completed. A chamada fail `toolu_01Tj26BDwcKyt5cKmzKef6Ge` aparece `tool.call.completed` às23:24:03.254Z com outputsuccess=true; nenhum evento da ação tool_calling_error `2ae63ded-ae77-4d59-b87f-17bda2ceb16f` foi encontrado. Já session_start action `ee887670-2dc9-4200-bcbc-672652ce7c13` registrou started/completed, sourceScope=project, executor=script, errorCode nulo.

**Impacto:** neste caminho, o modelo percebe falha de domínio, enquanto journal e automação apresentam sucesso de transporte. O usuário não consegue prever quando On tool error atua. Não se afirma que o contrato atual exige esse evento para toda falha semântica; a distinção não está clara no fluxo observado. Sintoma relacionado ao BROWSER-04, sem assumir causa idêntica.

**Melhoria:** definir e comunicar erros de transporte versus execução/domínio; preservar resultado semântico no journal e alinhar elegibilidade do hook a esse contrato. Hook configurado não equivale a evento executado: session_start PASS; tool_calling_error não comprovado neste caso. Ambos foram desligados após o teste.
