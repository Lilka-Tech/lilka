# Complemento da auditoria: nome do aplicativo e Apple Foundation

Data: 17/10/2026. Solicitação do usuário: registrar nome apresentado como `lilka.app` e retirar a integração experimental Apple Foundation, preservando dados locais.

## APPLE-01 — Integração experimental executava instalação e inicialização automáticas

**Constatação confirmada em código.** `AppModule` importava `AppleIntelligenceModule`. O módulo registrava `AppleIntelligenceSeed`, que, após o servidor começar a escutar, verificava disponibilidade, podia instalar `apfel` com Homebrew, reutilizar/iniciar o servidor local, descobrir modelos e criar/atualizar automaticamente o provider `apple-intelligence`. Portanto, o experimento estava efetivamente acoplado ao início do aplicativo. Não era apenas um provider genérico cadastrado pelo usuário.

**Correção implementada em código.** Removidos o módulo, seu instalador, gerenciador de processos, descoberta/seed e endpoint `appleIntelligenceRouter.queryStatus`, incluindo o contrato tRPC gerado. Removida a constante de configuração experimental. Testes exclusivos dos serviços retirados e suas entradas de manifesto/duração foram removidos; testes de compatibilidade histórica permanecem.

**Dados preservados.** O nome reservado `apple-intelligence` é ocultado dos catálogos de providers e modelos, incluindo a listagem por provider. O sincronizador geral usa esse catálogo e deixa de redescobrir o experimento. Não foi executada exclusão de providers/modelos, migração destrutiva, alteração de credenciais, desinstalação do Apfel/Homebrew ou interrupção de software externo. O enum, a leitura por ID e o adapter de compatibilidade histórica permanecem para referências já persistidas. Providers genéricos OpenAI-compatible, Ollama, LM Studio e um Apfel cadastrado com nome próprio continuam disponíveis.

**Limite.** Ocultar o experimento não converte automaticamente agentes históricos que ainda apontem para ele. Esses registros permanecem preservados e precisam de seleção explícita de outro modelo para novos usos. A alteração de código depende da atualização do runtime instalado para surtir efeito na interface; a validação instalada será consolidada no índice da auditoria.

## BRAND-01 — Nome nativo apresentado com extensão do bundle

**Relato do usuário.** A interface do sistema apresenta `lilka.app`, em vez de apenas o nome do produto. A captura anexada neste pedido mostra o controle de arquivamento deslocado; não mostra o nome do aplicativo e não serve como prova visual adicional desse item.

**Verificação local.** `/Applications/Lilka.app/Contents/Info.plist` já contém `CFBundleName=Lilka` e `CFBundleDisplayName=Lilka`. O `electron-builder.yml` também usa `productName: Lilka`. A extensão `.app` pertence ao arquivo de bundle no macOS; renomear esse arquivo sem extensão não é a correção de apresentação.

**Correção implementada em código.** O processo principal passa a definir `app.setName('Lilka')`, evitando que menus nativos e rótulos de runtime dependam do nome do arquivo. Foram preservados `com.lilka.app`, o diretório `~/.lilka`, o perfil Electron e as credenciais. A apresentação nativa após o rebuild/restart deve ser conferida na validação instalada; não foi afirmado que o relato é reproduzível em todas as superfícies do macOS.

## Validação executada

- `bun test ./test/unit/server/lilka/modules/providers/domain/use-cases/query-providers.use-case.test.ts ./test/unit/server/lilka/modules/models/domain/use-cases/query-models.use-case.test.ts ./test/unit/server/lilka/modules/models/domain/use-cases/query-models-by-provider.use-case.test.ts ./test/unit/server/lilka/modules/apple-intelligence/provider-name.enum.test.ts ./test/unit/server/lilka/modules/apple-intelligence/providers-config.test.ts ./test/unit/server/lilka/modules/apple-intelligence/ai-port-factory.test.ts ./test/unit/client/lilka/electron/config-smoke.test.ts`: **30 testes passaram, zero falhas, 88 assertions**.
- `bun run typecheck`: **passou** (`tsc --noEmit`, código de saída 0).
- Os novos casos verificam exclusão do builtin dos catálogos sem mutação do array original e preservação de um provider/modelo Apfel genérico.
- A primeira execução sem prefixo `./` também selecionou cópias históricas em `output/oauth-cloud-20261017/baseline-source/`, causando seis falhas de scripts antigos. A execução acima usa caminhos exatos e não inclui essas cópias; não houve mudança nos scripts atuais para satisfazer snapshots históricos.
- Biome format aplicado aos arquivos novos/testes. `biome check` do conjunto de use cases acusa configuração de parser incompatível com decorators de parâmetros Nest já existentes, além de avisos preexistentes; essa execução não estabelece um lint global aprovado.


## Reteste instalado pelo coordenador

Após atualização controlada do runtime e Electron, menu nativo apresentou Lilka. ConsoleProviders com busca apple e ConsoleModels com busca apple retornaram No results. Não foram excluídos registros/credenciais, nem desinstalados programas externos. O relato de extensão em outras superfícies do macOS continua distinto do nome do bundle, que permanece Lilka.app.
