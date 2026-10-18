> Atualização: as correções e validações posteriores de voz, OAuth, delegação ACP e outbox estão no [fechamento de qualidade de 18/10](desktop-quality-closure-20261018.md). Este documento preserva a evidência histórica.

# Resolução das pendências: uso local, WebMCP e validação integrada

Continuação de [implementação e validação](desktop-qa-implementation-and-validation-20261017.md). Ordem solicitada: primeiro uso sem login, depois WebMCP, depois demais pendências. Workspace e branch atuais preservados; sem publicação ou commit autorizado nesta rodada. Credenciais pessoais não são fixtures.

## 1. Uso sem login

O startup deixa de exigir login para o workspace local; setup de provedores continua independente da conta. A tela de login oferece “Usar sem conta”, sem criar usuário fictício, token ou autenticação simulada. Configurações explicam que a conta serve aos recursos cloud.

O principal local é o UUID persistido de UserSettings, já usado nos serviços locais. O contexto garante sua criação no primeiro uso e mantém leitura simples no caminho usual; criação concorrente usa uma única inicialização. Novos projetos recebem esse owner. Conta conectada usa seu próprio principal e logout retorna ao principal local sem reatribuir projetos ou copiar secrets. Projeto legado sem owner exige cópia explícita; não é reivindicado implicitamente.

Aceite local concluído. DOM de startup1pass/6asserts. Backend31tests/101asserts, incluindo Nest/HTTP/SQLite1pass/25asserts com8contextos concorrentes, projeto, hook, vault, histórico, clone legado e isolamento entre conta/local. Typecheck e builds passaram. Smoke Electron empacotado sem seed de autenticação passou (`withoutLogin:true`, `activeAccountId:null`, sem mock/token; projeto.ownerId=settings.id), editor/Unicode/colisão/cancelamento e transporte de áudio preservados. Resultado em `output/desktop-pending-resolution-20261017/offline-packaged-result.json`; relatório detalhado [backend sem conta](evidence/desktop-real-ux-audit-20261017/implementation-offline-principal-backend.md).

## 2. WebMCP

Aceite nativo concluído. A flag anterior `ModelContext` não era válida. No Electron41.3/Chromium146, a flag mínima `WebMCPTesting` habilita a API efetiva. O bridge usa `navigator.modelContextTesting.listTools/executeTool` com schemas e argumentos serializados conforme a versão, sem simular a API. A página registra ferramentas por `navigator.modelContext.registerTool`.

O smoke Electron real validou OFF→pedido ON→restart→API nativa, listagem/execução do callback, confirmação de ação sensível antes de qualquer efeito, rejeição de output excessivo e de ferramenta removida, navegação invalidando refs e isolamento entre projetos. Regressões browser62pass/196asserts e typecheck limpo. O diagnóstico anterior de runtime incompatível foi substituído por esta reprodução causal: a causa era a flag e o bridge, sem necessidade de upgrade. Referência de API: [WebMCP no Chrome](https://developer.chrome.com/docs/ai/webmcp); provas nativas no relatório de browser.

## 3. Demais pendências

Etapa iniciada após aceite WebMCP, dividida em cloud/vault, harness/memória e mídia/pacotes. Novos defeitos reproduzidos durante o QA são corrigidos nesta rodada.

### Cloud e secrets

Renderer e sidecar agora recebem a mesma origem de plataforma validada no bootstrap Electron. O frontend não depende de uma URL baked diferente daquela configurada para o sidecar. Teste do pacote com API/JWT/PostgreSQL reais, sem `page.route` ou sync manual:3reloads autenticados concluídos, falha503 induzida observada e recuperação por Connect/retry comprovada. Isso fecha o fluxo testado; não atribui retroativamente o ERR_FAILED anterior a CORS. Prova: `output/desktop-pending-resolution-20261017/auth-reload/result.json`.

O smoke final também comprovou access token expirado com refresh503: refresh token/usuário preservados, principal remoto revogado e nenhum access token expirado enviado. Recuperação200 rotacionou a sessão real no PostgreSQL; revogação seguida de401 limpou autenticação sem perder o projeto local. A fixture usa sessão assinada sintética, não autenticação OAuth do provedor.

Reconciliação usa journal durável anterior à escrita, UUID de storage único, promoção na transação de metadata/audit e referências ativas protegidas entre tenants e stores. Tombstones são revisitados para limpeza de escrita tardia; não existe varredura de arquivos desconhecidos. Worker de manutenção já existente executa o reconciliador; status de manutenção expõe só contadores por tenant.

QA encontrou schema ausente das APIs managed: migration2700 acrescenta metadata/audit/share e o registry inclui as entidades. Managed agora usa o mesmo journal com namespace próprio e tenant derivado do contexto confiável, sem ciclo de módulos; PostgreSQL sem journal falha antes de escrever. SQLite de desenvolvimento mantém transação coordenada. Metadata e auditoria são atômicas; leituras mantêm lock até decrypt e revogação persiste intenção antes de cleanup. Secrets pessoais globais mantêm a autoridade original do candidato ao trocar tenant. Down das migrations preserva provenance e credenciais.

Managed:39unit/112asserts;6PG/29asserts com arquivo cifrado real cobrem commit ambíguo, auditoria falha, leitura/revogação concorrente, restart e journal ausente. API HTTP real validou project/user/user_project, metadata sem plaintext, reveal auditado, revogação e negativos de anonimato/tenant/papel/plano; downgrade preserva leitura. Não há operação de rotação managed no contrato atual: rotação cloud é uma capacidade distinta. Logs e resultado em `output/desktop-pending-resolution-20261017/`.

Teste final do desktop com API59411/PostgreSQL/Redis/worker59412 reais: tool nativa de administração criou secret a partir de referência local sintética, vinculou nova revisão e concluiu run `04420dfe-6646-4854-94d1-67908203184f`. Reload sincronizou automaticamente a conta. UI carregou run, rotacionou secret para versão2, revogou e exibiu status de manutenção; novo uso foi rejeitado. Transporte do modelo é fixture determinística, sem chamada de LLM externo. Resultado: `output/desktop-pending-resolution-20261017/cloud-final-result.json`. [Journal e evidência de worker](evidence/desktop-real-ux-audit-20261017/implementation-vault-durable-reconciliation.md).

### Harness e memória

Corrigida a propagação de falha MCP para `OnToolError`: respostas de erro agora têm discriminador explícito. Falha ao persistir evento de hook não repete o efeito já executado. Curadoria exige task em execução e serializa publicação com cancelamento, impedindo publicação tardia de Crônicas.

Cadeia real validada: AiAdapter → SDK → subprocesso MCP → Knowledge/FTS com bindings → hook de erro/reparo → sucesso. Writer passou por ACK perdido, reabertura do SQLite e replay sem duplicação. Crônicas respeitam principal, consentimento e cancelamento. Geração do modelo é determinística; processos, armazenamento e side effects são reais. Lote principal44pass/293asserts e snapshot29pass/166asserts. [Evidência e limites](evidence/desktop-real-ux-audit-20261017/phase3-harness.md).

A revisão de autenticação corrigiu autoridade antiga durante troca de conta, preferências assíncronas atravessando identidades e exclusão indevida de refresh token após falha transitória. Respostas503/rede/timeout preservam a sessão local sem enviar access token expirado;401/403 revogam a sessão. Regressão51pass/201asserts, incluindo ordem causal e respostas atrasadas.

### Mídia, acessibilidade e pacotes

Whisper local transcreveu fala sintética; Firefox reproduziu o MP3 no MediaViewer real. Corrigido abort nativo de AX provocado por conversão indevida de CFBoolean/CFNumber para CFString. Controle por PID de janela sintética passou com digitação Unicode e clique background-AX, liberação de snapshot e rejeição de referência expirada. Nenhuma permissão do sistema ampliada e nenhum microfone usado.

Editor MCP agora preserva e permite configurar Streamable HTTPS, valida URL e aplica somente parâmetros suportados pelo transporte. SDK real inicializou/listou/executou ferramenta com TLS e respostas SSE locais; UI validou erro, conexão, desconexão e persistência após reload. Plugin local passou por importação/revisão/ativação/binding/execução/remoção; skill inexistente retorna404, corrigindo500. Cookies de projetos distintos ficaram isolados e persistiram após reinício. [Provas, testes e escopo](evidence/desktop-real-ux-audit-20261017/phase3-media-packages.md).

### Pré-requisitos de validação externa/humana

OAuth real de substituição exige conta QA substituível com entitlement; não foi acionado login/CLI pessoal para obter PASS. [Pré-requisitos exatos](evidence/desktop-real-ux-audit-20261017/oauth-real-qa-prerequisites.md). VoiceOver humano é uma camada diferente de árvore AX/DOM. Esses limites devem permanecer explícitos quando não houver prova; credenciais pessoais e permissões do sistema não são fixtures.

Delegação ACP `send_task` para steps autorizados de agência já executa. Spawn autônomo ACP→filho nativo ainda exige contrato explícito de seleção/configuração do filho, contexto, grants, cancelamento e journal; não foi anunciado como capability executável sem esse contrato. Eventos aceitos no storage têm replay idempotente; eventos ainda não aceitos não possuem outbox durável antes de crash. Marketplace externo e seleção autônoma de tools por LLM externo não são comprovados pelas fixtures locais.

## 4. Fechamento da validação

- Regressão isolada por arquivo: **110 arquivos, 823 testes passando, zero falhas**. Manifest:1489 arquivos/1378 batches. Runner e resultados em `output/desktop-pending-resolution-20261017/isolated-regression/`.
- Suite PostgreSQL/Redis cloud: **28 testes,114 assertions, zero falhas**, incluindo journal, managed secrets, runner e BullMQ. Esse lote é separado do collector sem variáveis de banco.
- Codegen, typecheck, runtime policy e `git diff --check`: sem erros. Build runtime, build UI e empacotamento mac-arm64 concluídos. Fingerprint do fonte e artefatos: `output/desktop-pending-resolution-20261017/build-fingerprint.json`.
- Pacote final: botão real “Use without an account”, projeto local, editor Unicode/salvar/cancelar/colisão, permissões e bytes de áudio passaram. Smoke WebMCP nativo repetido com sucesso. Firefox headless cobriu playback, plugin e editor MCP; Electron/CDP cobriu os recursos exclusivos do desktop.
- Seis tabelas de credenciais pessoais e chave local comparadas por hash com baseline da rodada: **7/7 iguais**. Artefato contém somente booleans, sem hashes ou valores: `output/desktop-pending-resolution-20261017/credential-preservation.json`.
- Revisão independente final de Auth não encontrou outro defeito concreto; DOM16pass/98asserts. Fixtures HTTP/worker e containers PostgreSQL/Redis encerrados, diretórios com secrets sintéticos e baseline privado removidos. Portas de QA fechadas e app instalado ainda ativo: `output/desktop-pending-resolution-20261017/cleanup.json`.

O candidato permanece em `dist-electron-out/mac-arm64/Lilka.app`; `/Applications/Lilka.app` não foi substituído. Sem commit ou publicação nesta rodada. Os limites externos/humanos e de contrato acima continuam pendências reais; não impedem o uso local sem login nem o WebMCP comprovado.
