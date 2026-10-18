# ETAPA3 — mídia, acessibilidade e packages

## Áudio sintético real

`LILKA_QA_KEEP_MEDIA_SERVER=1 bun test/scripts/media-synthetic-transcription-smoke.ts`:PASS. saySamantha gerou fala sintética sem microfone; ffmpeg gerou MP3; AudioPromptController HTTP e TranscriptionService reais processaram com tinyWhisper. Modelo público tiny.pt existente lido em cache, sem download/cópia de dados pessoais. Transcript: "the blue notebook is on the wooden table. This is a synthetic audio test.". HTTP201,12860bytes,previewbytes idênticos. Prova media-synthetic-transcription-proof.json.

Firefox headless PlaywrightCLI, servidor isolado127.0.0.1:61473: clique Play synthetic audio; duration4.133625,currentTime1.02402,pausedfalse,errornull,readyState4. Apenas áudio sintético. Não é teste humano VoiceOver, que permanece gate humano.

## AX nativo — bug real encontrado e corrigido

Addon carregava e axIsTrusted retornava true, mas getAxElements para PID de Electron sintético próprio abortava com `Rust cannot catch foreign exceptions, aborting`. Reprodução no controlador Node separado confirmou que não era apenas inspeção do próprio processo. Causa: AXValue é CFBoolean/CFNumber em vários controles; copy_string_attr reinterpretava qualquer valor como CFString, causando exceção Objective-C estrangeira que Rust não captura.

Correção em ax.rs: verificar CFGetTypeID antes de converter strings; bool/number viram texto tipado, valores desconhecidos são liberados/omitidos. AXChildren exige CFArray e bounds exige AXValue. Nome vazio AXTitle agora permite fallback AXDescription; isso recupera labels de campos/botões nativos que antes ficavam vazios. Teste Rust cobre stringUnicode/bool/number/array desconhecido sem cast inválido. Native addon reconstruído localmente; nenhuma permissão ou app pessoal alterado.

`node test/scripts/ax-synthetic-window-electron-smoke.mjs`:PASS com TargetedMacStrategy e addon reais num controlador separado, alvo exclusivamente PID/janelaUUID própria. Campo recebeu `QA ação 日本語` e botão incrementou DOMclickcount1, ambos modebackground-ax; fallbackglobal lança erro se acionado, nunca foi usado. Snapshot liberado, ação após release rejeitada e0snapshots restantes. Prova ax-synthetic-window-native-proof.json. `cargo test --manifest-path src/infrastructure/native/computer-use/Cargo.toml`:5pass/0fail. Erro posterior de script (nome de classe incorreto) foi corrigido para TargetedMacStrategy; não era falha de produto. Processos sintéticos foram encerrados, inclusive filho órfão da reprodução de abort; nenhum processo pessoal foi encerrado.

## Plugin/skill — jornada real de UI

FirefoxCLIheadless, fixtureNest/Vite5176 isolada, projeto71afb92d-277f-48c2-9afc-9ea95b0fa9e3 e agentea10e16da-ac2f-42c6-a45f-d7e9aef82567. Pacote sintético em/tmp/lilka-phase3-package com .claude-plugin/plugin.json e SKILL.md/manifest/script próprios. UIinspect reconheceu claude1.0.0/skill supported; selecionou Project/projetoQA; Import for review→Reviewed—activate. Workshop/agent/Capabilities/Plugins→Enable; reload confirmou switchcheckedtrue. APIlistAgentPluginBindings confirmou active:true e permissionId persistido. Script real via skillRouter retornou QA_PHASE3_SKILL_87921. Cancelar remoção manteve pacote; confirmarRemoveplugin→reload mostrouNoimportedplugins. Binding virouactivefalse/permissionIdnull/degradedReasonremoved; script deixou de executar.

Origem comprovada pelo manifesto e DTOAPI `provenance:local-import`, formatoClaude; não foi inferida origem marketplace pelo nome e não se afirma instalação da loja remota. Não houve seleção de ferramenta por LLM neste teste; binding e execução real do script foram verificados separadamente. Prova package-ui-journey-proof.json.

Achado de qualidade corrigido: skill removida/inexistente davaHTTP500. SkillCatalogService agora emite NotFoundException e router usa throwDomainError compartilhado; outros erros continuam erros. Testes11pass/22asserts, incluindo não executar script ausente e preservar erro inesperado. HTTP real após reinstanciar fixture confirmou404/NOT_FOUND para o ref removido, registrado na prova.

## MCP HTTPS e respostas SSE reais

Achado funcional: editor forçava transportstdio e não exibiaURL, embora servidor/adapter suportassem streamable-http. Editar MCPremoto sobrescrevia transporte. Corrigido seletorSTDIO/StreamableHTTPS, URL remota, validaçãoHTTPS sem credenciais embutidas, guardascanSave específicas e payload só com parâmetros aplicáveis. Env mostra-se somenteSTDIO, pois adapterremoto não implementa headers via envData. Descrição do editor/layout coerente; keysEN/PT/ES adicionadas pelo ownerconfiguration.

Fixture localhost com SDKMCP oficial, TLS autoassinado e respostaSSE (`enableJsonResponse:false`). Somente processos de teste recebem CA viaNODE_EXTRA_CA_CERTS e opt-in existente LILKA_MCP_ALLOW_PRIVATE_NETWORKS=true. Não se desabilitou validaçãoTLS nem se mudou guard padrão (HTTPS obrigatório/privatenetworks negadas). Não houve endpoint externo.

`bun test/scripts/mcp-http-phase3-client-smoke.ts <https-fixture-url>`:PASS com McpConnectionAdapter e policy reais; initialize/listqa_echo/callUnicode sobwithoutGeneration→QA_HTTP_ECHO:ação 日本語; disconnect e chamada posterior rejeitada. Não é suporte ao protocoloSSElegado separado: transporte testado é StreamableHTTP com respostasSSE nativas.

UIFirefox: NewMCP→StreamableHTTPS; URLhttp foi rejeitada com mensagem e draft preservado. URLhttps63469/mcp salvou; Connect→connected e1tool qa_http_phase3_ui_qa_echo. Disconnect→disconnected; reload e edição do nome preservaram transportstreamable-http e URL exata. Prova mcp-http-native-proof.json. TesteDOM1pass/6asserts cobre edição remota legadasse normalizada e impede sobrescrita silenciosa porSTDIO.

## Cookies do browser

`node test/scripts/work-browser-cookie-electron-smoke.mjs`:PASS com Electron real e getWorkBrowserPartition de produto. Duas webviews de projetosQA distintos carregam mesma origemlocalhost; cookie sintéticoA somente no projetoA. Reinício completo com mesmo perfil descartável preservouA e manteveB sem cookie. Perfil removido no finally; nenhum perfil instalado/pessoal tocado. Prova work-browser-cookie-native-proof.json.

## Limites reais

VoiceOver por pessoa continua gate humano. Marketplace externo não foi publicado/instalado nesta jornada local. O testeMCP usou infraestruturaHTTPS local confiada apenas nos processos isolados. Uso de skills foi execução determinística real do script, sem alegar seleção autônoma por modelo. Nenhuma credencial pessoal foi alterada/copiada nos artefatos.

Reforço de playback no produto: Firefox abriu projeto sintético dd5e39c0-7dc4-444f-9849-5cbf7a9fe525→Work→Files→qa-speech.mp3. MediaViewer real renderizou audio com controls; reprodução avançou currentTime1.961687/duration4.133625/readyState4/errornull. Arquivo é o mesmo MP3 sintético da transcrição. RESTworkspace-asset foi encaminhado pela route somente ao Nest local49449 porque Vite da fixture não possui essa proxy; nenhuma resposta/mídia foi simulada.

Regressão final:4arquivos (TargetedMacStrategy/McpSecurityPolicy/McpConnectionAdapter/TranscriptionService),38pass/0fail/115asserts. SkillCatalog+SkillRouter11pass/22asserts; McpEditorDOM1pass/6asserts; Rust5pass. Typecheck completo exit0. Nenhum teste pago/nuvem externa executado.
