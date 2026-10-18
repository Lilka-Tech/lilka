# Erros e oportunidades — browser, marketplace, skills e configurações

## BROWSER-01 — Ativação de WebMCP depende de variável de ambiente sem controle visível de produto

- Tipo: oportunidade de usabilidade/configuração; prioridade P2.
- Evidência confirmada em código atual: `src/client/lilka/electron/work-browser-webmcp.ts:7-17` somente habilita `ModelContext` quando `LILKA_WORK_BROWSER_WEBMCP=1` antes de `app.whenReady()`. Busca por `LILKA_WORK_BROWSER_WEBMCP`/`WebMCP` nas features do cliente não encontra controle de configuração; as ocorrências ficam no processo Electron/bridge.
- Reprodução de inspeção: abrir o arquivo indicado e buscar a configuração nas features do cliente. Confirmado no desktop: fixture local abriu nos projetos QA A/B e mostrou `navigator.modelContext unavailable`. O browser não apresentou controle de ativação ou motivo; navegação manual DOM carregou normalmente. Não representa falha do carregamento da página.
- Impacto: usuário comum e agente não conseguem distinguir recurso desativado de site que não oferece ferramentas estruturadas; habilitação exige conhecimento externo e reinício do processo.
- Oportunidade: mostrar capacidade disponível/indisponível e motivo no navegador/configurações; oferecer ativação guiada com indicação de reinício, se o runtime suportar. Preservar fallback de navegação DOM.

## BROWSER-02 — Conteúdo HTML sem cor de fundo fica ilegível no tema escuro

- Tipo: interface/acessibilidade; prioridade P2; observado no desktop instalado.
- Reprodução: no projeto QA A ou B, abrir Browser e navegar para a fixture local `http://127.0.0.1:8879/`, cujo HTML usa estilos padrão do navegador, com texto preto e sem background explícito. Abrir o app em tema escuro.
- Evidência: screenshot CUA da janela `Open Work · Lilka` durante conversa `0f62cbab-c002-4acb-8fdb-87cd0aa21421`: fundo do guest aparece escuro como o app, texto preto em heading/paragraph/output quase invisível; inputs e botões continuam brancos. AX confirma o conteúdo presente e legível semanticamente.
- Impacto: páginas válidas que dependem do fundo padrão branco perdem contraste visual; o usuário pode interpretar página carregada como vazia ou quebrada. Não é falha de carregamento nem de cookies.
- Oportunidade: garantir fundo padrão legível para o guest (respeitando estilos explícitos e color-scheme da página) e validar light/dark com HTML sem CSS.

## BROWSER-03 — Agente ACP perde o projeto ativo ao executar ferramentas do navegador

- Tipo: funcionalidade/integração de harness; prioridade P1, bloqueia validação agêntica.
- Reprodução real: projeto QA A `0878414c-0e27-4d96-b7b5-0c7bfbbf7fba`, agente QA Harness Echo `ca1ef0bd-24d1-43f4-9f5c-1c40009e8a77`, Cursor ACP/Claude Opus 5.5. No editor Capabilities conceder somente grupo `work_browser` (10 ferramentas), abrir chat do projeto com aba fixture local ativa e pedir list_tabs/snapshot/type/click/list_page_tools/screenshot.
- Evidência: conversa `0f62cbab-c002-4acb-8fdb-87cd0aa21421` criada pela UI. Atividade mostra MCP `lilka-workspace` → `execute_tool` com `name: work_browser_list_tabs, args: {}`. Resposta final real informa `Execution error: Work Browser tools require an active project workspace` (`TOOL_EXECUTION_ERROR`) para `work_browser_list_tabs` e `work_browser_list_page_tools`. URL do chat e browser pertencem ao projeto QA A ativo.
- Impacto: browser manual funciona, mas o agente não consegue nem descobrir abas do seu projeto; nenhum snapshot/clique/digitação/screenshot agêntico foi concluído. Não considerar a resposta textual como prova de navegação.
- Ação: bloqueio comunicado ao coordenador para corrigir propagação de contexto do workspace no caminho ACP/MCP. Reteste necessário após correção; causa exata ainda não confirmada.

## BROWSER-04 — Atividade da chamada MCP exibe sucesso genérico enquanto execução efetiva falha

- Tipo: observabilidade/interface; prioridade P2.
- Reprodução: na conversa BROWSER-03, expandir Show activity details e detalhes de Agent Tool para a chamada `execute_tool(work_browser_list_tabs)`.
- Evidência UI: argumentos da ferramenta aparecem corretamente, mas bloco de retorno mostra somente `{ "success": true }`. A resposta final do próprio agente relata `TOOL_EXECUTION_ERROR` e ausência de workspace ativo.
- Impacto: interface sugere sucesso da ferramenta e omite erro/dados que orientam o diagnóstico; uma revisão superficial poderia concluir que a automação funcionou.
- Oportunidade: distinguir transporte ACP da execução da ferramenta e apresentar retorno/erro efetivo, sem expor segredos.

## MARKET-01 — Instalação de skill não explica destino nem oferece próximo passo

- Tipo: usabilidade/gerenciamento de recursos; prioridade P2; observado no desktop.
- Reprodução: Marketplace → Skills → `grill-me` (Lilka-Tech, versão1.0.1) → Preview → Install skill. Aguardar confirmação e abrir Installed → grill-me.
- Evidência: instalação concluiu e item passou a Installed; não houve seleção de projeto, explicação de instalação pessoal/global, link para abrir skill, link para conceder ao agente ou ação de remover. Detalhes oferecem apenas botão Installed desabilitado e Preview. Antes da instalação, Installed estava vazio; depois exibiu somente grill-me.
- Impacto: usuário não sabe onde a skill ficou disponível nem como aplicá-la ao seu projeto/agente ou desfazer a instalação a partir do mesmo fluxo. A confirmação Installed sozinha não prova uso pelo agente.
- Oportunidade: indicar escopo/destino antes de instalar e oferecer ações contextualizadas após sucesso (abrir pacote, vincular/clonar no projeto, gerenciar/remover quando suportado).

## MARKET-02 — Comentários exibem zero fixo como se fossem dados consultados

- Tipo: fidelidade da interface/oportunidade de produto; prioridade P3.
- Reprodução UI: selecionar qualquer item observado (`grill-me`, `Content Pipeline`) e abrir detalhes/Preview.
- Evidência UI: métrica COMMENTS0/none published e seção PUBLIC COMMENTS com No public comments on this listing. Evidência código: `MarketplaceDetailPanel.tsx:156,169` define zero e texto diretamente, sem dado de comentários no contrato do componente. Não foi provada existência de comentários omitidos em servidor.
- Impacto: ausência de implementação/consulta é apresentada como contagem verificada. Usuário pode interpretar zero como prova de falta de feedback do pacote.
- Oportunidade: omitir métrica até suportada, ou informar indisponibilidade explicitamente; consultar dados reais se comentários forem recurso do produto.

## BROWSER-05 — `work_browser_type` aceita alvo não editável e pode apagar o conteúdo inteiro da página

- Tipo: robustez/correção da automação; prioridade P1.
- Reprodução real: reteste `96f13086-75bc-4de5-91fa-fce8489805d0`, Cursor ACP usando work_browser após correção do contexto. Agente solicitou snapshot interativo, depois completo para ver cookie/storage, e reutilizou `e1` do snapshot interativo para digitar o marcador. Snapshot completo remapeou os refs; `e1` passou a corresponder a um contêiner da página.
- Evidência visual/AX: antes havia heading, input Marcador, botões Salvar/Limpar e outputs; depois o guest em `127.0.0.1:8879/` contém unicamente texto `QA-A-AGENT-20261017`. O próprio agente relata `Snapshot pós-digitação veio vazio; tento novamente`. Sem intervenção manual no guest durante execução.
- Evidência código: `work-browser-bridge.ts` atribui `el.textContent = texto` quando alvo não possui `value`, sem exigir input/textarea/contenteditable. Não há rejeição dessa escrita num contêiner.
- Impacto: erro de ref do modelo se transforma em mutação destrutiva do DOM em vez de erro recuperável. Em página real isso pode remover formulários e impedir continuidade; reload recupera a fixture, mas o caminho solicitado falhou.
- Oportunidade/correção necessária: rejeitar alvos não editáveis; tornar refs de snapshots antigos inequivocamente inválidos (inclusive troca interactive/full) e exigir novo snapshot após erro. O agente também precisa usar sempre o snapshot mais recente, mas instrução isolada não substitui validação no executor.

### Reteste do BROWSER-03

Após patch do coordenador e restart do runtime, a conversa `96f13086-75bc-4de5-91fa-fce8489805d0` confirmou `work_browser_list_tabs` (aba `27749582-873f-4fea-bde0-3c1c0af8fbeb`), navegação/reload, snapshots interativo/completo, `work_browser_list_page_tools` com `{ "supported": false, "tools": [] }` e screenshot PNG. O bloqueio de projeto ativo foi corrigido e validado real; o fluxo de digitar/salvar encontrou o problema independente BROWSER-05. WebMCP continuou indisponível na configuração preservada.

### Recuperação validada do BROWSER-05

Na mesma conversa, o follow-up `QA_BROWSER_SAFE_20261017` executou navegação/reload → snapshot interativo → type com ref atual → novo snapshot interativo → click em Salvar → snapshot completo → screenshot. O guest permaneceu íntegro e exibiu `{"cookie":"lilka_qa_marker=QA-A-AGENT-20261017","storage":"QA-A-AGENT-20261017"}`. Portanto há workaround para continuar a auditoria; o risco de alias entre snapshots e escrita em não editável permanece sem correção nesta avaliação.

## MARKET-03 — Categoria Icons inclui extensão de processamento de imagens sem versão instalável

- Tipo: catálogo/consistência do contrato e usabilidade; prioridade P2.
- Reprodução real: Marketplace → Icons → buscar `Image Converter Pro` → selecionar item → Preview.
- Evidência: resultado classificado `icons`, origem `Published on Lilka`, autor genérico `Publisher`; descrição informa suíte para converter/redimensionar/cortar imagens diretamente no VS Code. Detalhe diz `Icons applied to the Code explorer`, porém Install fica desabilitado e não mostra motivo. Só no Preview aparece `Installation unavailable — This item has no publishable version`.
- Impacto: usuário encontra conteúdo apresentado como pacote aplicável no Lilka, mas não pode instalá-lo; categoria e descrição prometem capacidades diferentes. Outros resultados visualizados em Icons incluem CLI Launcher, linguagem e Image Converter, mas somente Image Converter foi detalhado.
- Oportunidade: separar referências externas de pacotes publicados/compatíveis, validar categoria e versão antes de promover ao catálogo e mostrar motivo da indisponibilidade no próprio detalhe. Não foi executado pacote nem comprovada a origem técnica do dado remoto.

## PROVIDER-01 — Lilka Free não oferece diagnóstico sem iniciar fluxo de conexões

- Tipo: usabilidade/diagnóstico; prioridade P2.
- Reprodução: Console → Providers → Set up Lilka Free.
- Evidência UI: após carregar, mostra texto `Free models and the default agent mode are selected automatically`, botão `Connect agents and sign in`, e disclosure Manage API keys. Nenhum estado de ACP já conectado, backend generativo efetivo ou teste de saúde aparece antes desse botão. Código `LilkaFreeWizard.tsx` confirma que botão inicia `loginAllFree` e relatório só existe depois da mutation.
- Impacto: quem deseja apenas entender por que a execução está indisponível é direcionado a um assistente que pode instalar agentes/conectar contas. Durante esta auditoria Cursor real já funcionava, mas esse estado não apareceu no diagnóstico inicial do wizard.
- Oportunidade: exibir recursos existentes e saúde em modo leitura, separar descobrir/testar de instalar/conectar e explicitar backend que será usado por modelo/ação. O botão de conectar não foi executado nesta avaliação, preservando conexões e defaults.

## PROVIDER-02 — Lista “Configured providers” mistura templates sem autenticação com recursos utilizáveis

- Tipo: clareza de estado; prioridade P2.
- Reprodução: Console → Providers, sem alterar chaves.
- Evidência UI: seção Configured providers lista providers de sistema com Add API key, incluindo Azure com URL literal `https://YOUR_RESOURCE.openai.azure.com/openai/v1`; Models mostra somente Apple Foundation e Lilka Free, ambos Pending metadata. OAuth informa No connected accounts para OpenAI/Copilot.
- Impacto: rótulo “configured” pode ser interpretado como pronto para executar; configuração nominal do template não corresponde à disponibilidade real. Isso dificulta escolher backend que suporte uma tarefa.
- Oportunidade: distinguir templates/configurado/autenticado/testado/disponível e apresentar ação de diagnóstico por recurso. A chamada de teste local Ollama falhou com mensagem clara de serviço indisponível; isso foi um teste de falha esperado, não prova de regressão do provider.

## ACP-01 — Busca do catálogo não reduz a extensa seção de mapeamento de perfil

- Tipo: usabilidade/densidade; prioridade P3.
- Reprodução: Console → ACP → digitar `QA_NO_MATCH_20261017` em Search ACP.
- Evidência: lista principal passa a No results/Adjust your search, mas Profile ACP mapping continua exibindo seletores para todo o registry, inclusive ACPs não instalados/indisponíveis. Cada um repete `Use the requested ACP when installed`; nesta instalação apenas Cursor estava configurado.
- Impacto: busca parece terminar numa página sem resultados enquanto grande quantidade de configuração não relacionada permanece; aumenta navegação e chance de alterar mapeamento global por engano.
- Oportunidade: filtrar/colapsar mapeamento por busca, priorizar instalados e informar explicitamente que a busca afeta apenas catálogo. Nenhum mapeamento foi alterado.

## USAGE-01 — Telemetria de ACP mostra zero tokens e modelo desconhecido sem diferenciar ausência de medição

- Tipo: observabilidade/fidelidade de dados; prioridade P2.
- Reprodução: após chats reais Cursor/Claude Opus 5.5, abrir Console → Usage and costs.
- Evidência UI: Calls8, ACP8calls·0tokens, Input/Output/Total0, No price8, Recorded costUnavailable; tabela mostra `Modelo desconhecido`. Nos chats a UI exibiu Claude Opus 5.5, e Context window informa provider não reportou janela/usage.
- Impacto: zero pode ser lido como consumo medido nulo; a tabela perde a identidade visível no chat. Não há evidência de custo real zero nem de cobrança incorreta.
- Oportunidade: diferenciar desconhecido/indisponível de zero observado, preservar backend/modelo selecionado como contexto quando provider não reporta usage e explicar cobertura da medição ACP.

## TRANSCRIPTION-01 — URL relativa no desktop produz falso diagnóstico de dependências ausentes

- Tipo: funcionalidade/diagnóstico; prioridade P1, bloqueia preparação e envio de áudio no app instalado.
- Reprodução UI: Console → Transcription, app carregado de `file:///Applications/Lilka.app/.../index.html`. Tela mostra `Missing dependencies: ffmpeg, Whisper. Install them to use local transcription.`
- Evidência local real: sidecar do desktop (Bun do runtime instalado, PID1878) atende `http://127.0.0.1:54899/health` com produto Lilka/runtime desktop/database ready. `GET /api/audio-prompts/health` nesse origin retorna HTTP200 e `{ "ffmpeg": true, "whisper": true }`. ffmpeg9.0.2 executa `-version` e Whisper instalado executa `--help`, ambos exit0, sem instalação/download.
- Causa confirmada no código: TranscriptionTab chamava `fetch('/api/audio-prompts/health')`; no renderer `file:` isso não aponta para o servidor local. O catch convertia falha de transporte em ambos os binários ausentes. ChatComposer tinha a mesma URL relativa no POST de áudio, bloqueando o envio pelo mesmo motivo.
- Impacto: usuário é orientado a instalar componentes já presentes e gravação/transcrição não chega ao sidecar. Ausência de modelo específico é questão separada: `tiny.pt` já existe no cache; `base` não foi encontrado nem baixado.
- Correção mínima aplicada sob autorização do coordenador: helper `resolveLocalApiUrl` deriva origin de `config.trpcUrl`, respeitando porta dinâmica do Electron; health e POST de áudio usam esse helper. Desenvolvimento HTTP mantém caminho relativo/proxy.
- Validação de código: `bun test test/unit/client/lilka/electron/desktop-config.test.ts` —4pass/8assert; `bun run typecheck` —exit0. Após rebuild do renderer com assets relativos e reabertura, o root confirmou por AX e screenshot Console → Transcription: `ffmpeg and Whisper are available on this Mac.` O diagnóstico UI passou. Depois, agente real executou `transcribe_audio` com arquivo AIFF sintético, modelo tiny já instalado e idioma en; retornou transcrição4s/1segment. Upload POST pelo composer e microfone não foram exercitados, portanto essa rota corrigida permanece sem prova UI direta. Nenhum microfone ou modelo novo foi habilitado.
- Oportunidade remanescente: distinguir erro de transporte do diagnóstico de binários, com ação de retestar saúde; exibir motivo verificável quando houver dependência realmente ausente.

## UI-LOCALE-01 — Interface em inglês mantém mensagens de sistema e metadados nativos em português

- Tipo: consistência/localização; prioridade P3.
- Reprodução: Profile → Account confirma LanguageEnglish; abrir Appearance, Usage e testar provider local indisponível.
- Evidência: Appearance mostra descrições nativas `Mantém as superfícies originais...`, `Fundo pessoal padrão...`; Usage mostra `Modelo desconhecido`; erro de provider aparece `Serviço indisponível: não foi possível conectar ao provider...`, entre títulos/ações em inglês.
- Impacto: vocabulário e mensagens variam por superfície sem escolha explícita do usuário. Não se trata de conteúdo de conversa ou título personalizado.
- Oportunidade: aplicar catálogo de tradução a metadados nativos e erros formatados de domínio, preservando identificadores técnicos.

## MCP-01 — Validação de comando mostra estrutura interna de erro e não anuncia executáveis permitidos

- Tipo: usabilidade/recuperação; prioridade P2.
- Reprodução UI: Console → MCP → New server; preencher fixture local com command `/usr/bin/python3`, depois `python3`, e salvar.
- Evidência: erro é apresentado como array JSON com `code: custom`, `message`, `path: []`; primeiro `MCP stdio command must be an allowlisted executable name`, depois `MCP stdio command "python3" is not allowed`. Campo não lista executáveis aceitos antes de salvar.
- Impacto: usuário precisa descobrir restrições por tentativa; aparência técnica do erro dificulta corrigir configuração válida do seu ambiente. A política de allowlist em si funcionou e não foi contornada.
- Oportunidade: apresentar mensagem direta por campo e lista de executáveis permitidos, mantendo bloqueio e sem sugerir desativar política. A fixture foi adaptada para Node stdlib com command `node`, permitido pelo produto, e conectou com 1 ferramenta.

## PLUGIN-01 — Vínculo ativo da skill pode perder permissão após editar outras capacidades

- Tipo: integração de recursos/contexto; prioridade P1.
- Reprodução real: importar fixture declarativa `qa42-desktop-audit`1.0.0 no projeto QA A, revisar e ativar; em QA Harness Echo → Capabilities → Plugins, habilitar somente `.../skill/qa42-audit` (UI mostra1active/trusted and active). Pedir uso explícito da skill no chat Cursor/Claude Opus5.5.
- Evidência: conversa `b8740998-bd92-4a9b-841e-fdfac178eae2`; agente real busca skill/qa42 e lista ferramentas, mas relata contexto `Skills (none)`, sem recurso para ler/descobrir skill e sem resultados. Não produziu a frase oculta da skill. UI anteriormente confirmou o componente habilitado.
- Impacto: importação e concessão parecem prontas, porém comportamento não está disponível no executor ACP; usuário não consegue usar a skill instalada pelo caminho anunciado.
- Ação: bloqueio comunicado ao coordenador; causa exata pendente de inspeção. Não foi alterado banco ou contornada permissão. Comando do mesmo plugin está sendo testado separadamente e não é prova de funcionamento da skill.

### Diagnóstico e workaround do PLUGIN-01

Inspeção read-only pelo agente de harness comprovou binding ativo apontando para `permissionId` inexistente em `tool_call_permission`; a projeção da skill existia. A sequência UI foi habilitar plugin e depois editar ferramentas/MCP do mesmo agente. O diagnóstico do código identificou invalidação incompleta da lista de agentes e substituição de permissões por estado antigo; bind com registro active não repara referência ausente. Evidência detalhada do outro agente: `output/desktop-real-ux-audit-20261017/plugin-binding-readonly-diagnosis.md`.

Workaround executado: plugin skill OFF→UI0active→ON→UI1active, sem editar outras permissões antes do chat seguinte. Harness confirmou nova permissão existente e1skill/15tools. Conversa `570e62ea-d588-4de3-9187-29cc759ec030` recebeu skill inline e devolveu frase oculta `QA_PLUGIN_42_20261017: ciano, capivara, 42.`. Portanto skill funciona com vínculo válido; bug é perda/inconsistência de binding durante edição, não incompatibilidade geral com ACP. O componente foi desativado após a prova.

## KNOWLEDGE-01 — Managed upload de Markdown falha antes de criar fonte

- Tipo: funcionalidade/erro de transporte ou persistência; prioridade P1 para upload, com alternativa textual disponível.
- Reprodução real: projeto QA A → Harness → Knowledge → Project Memory → Managed upload → selecionar `qa42-source.md` (581bytes).
- Evidência UI: erro `The "chunk" argument must be of type string or an instance of Buffer, TypedArray, or DataView. Received type number (35)`; lab permaneceu0sources/0artifacts e arquivo não foi incorporado.
- Impacto: importação de documento suportado e pequeno é bloqueada; mensagem interna de runtime não permite recuperação orientada. Causa exata não foi provada neste bloco.
- Workaround real: inserir texto sintético no formulário Text, adicionar fonte e Sync. UI confirmou1source/2chunksREADY e busca lexical retornou referência e conteúdo correto. Isso valida a alternativa, não corrige nem aprova o upload.

## NATIVE-01 — Apple Foundation retorna exemplo A2UI para solicitação mínima de texto

- Tipo: fidelidade da execução/contexto; prioridade P2; observado, causa não determinada.
- Reprodução real: criar agente QA nativo `77045672-3628-4185-997c-07bbba8beb9c`, modelo já disponível `apple-foundationmodel`,0tools, prompt de sistema curto com dados sintéticos. Vincular ao projeto por step da agência QA Apple Link e selecionar no chat. Enviar `Reply only 42.`.
- Evidência: conversa `e4072d8e-b6d8-4cb7-80d3-c5dab5d98964` respondeu JSON com `version:v0.9`, `updateComponents`, Button `Click me!` e ação `https://a2ui.org/basic_catalog/v0.9/button/click`, sem responder42. Nenhuma ferramenta foi chamada nem link aberto.
- Contexto verificado em modo leitura: servidor Apfel local já ativo, health200/model_availabletrue/context_window4096, capabilities_reportedfalse. Não houve start/download ou nova credencial.
- Impacto: backend acessível e geração concluída não equivalem a tarefa atendida. Não há prova de suporte nativo a ferramentas/subagents com esse modelo nesta configuração.
- Oportunidade: investigar instruções de UI/contexto enviadas ao backend e compatibilidade declarada/efetiva; oferecer indicação verificável de limitação do modelo. Não atribuir a causa ao modelo ou ao harness sem comparação adicional.

### Limite do NATIVE-01

O agente de harness executou controle local separado com apenas a instrução `Reply only42`; Apple também não respeitou o limite e produziu prosa. O contexto nativo do app inclui instrução A2UI, mas overflow não foi provado. Portanto há evidência de inadequação da resposta nesta configuração, sem atribuição exclusiva ao app. Esse backend não forneceu prova de execução complexa de subagents ou ferramentas nativas nesta auditoria.
