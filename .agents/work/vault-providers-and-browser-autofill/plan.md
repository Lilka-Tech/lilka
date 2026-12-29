# Plano de Execução — Provedores de Cofre Agnósticos, Sync `.agents/` e Autofill no Work Browser

## Objetivo

Criar uma camada agnóstica de provedores de cofre (Vault Providers) com adaptador inicial para **1Password via `op` CLI integrado ao 1Password Desktop (Touch ID)**, unificando dois fluxos com fronteiras de segurança isoladas:

1. **Harness Secrets & Sync `.agents/`:** mapeamento versionável em `<project>/.agents/secrets.yaml` (sem valores em texto plano) + sincronização explícita (pull/push) para `<project>/.agents/.env` (`0600`, gitignored), facilitando onboarding e gestão de secrets em times.
2. **Work Browser Autofill:** dropdown inline nativo nos campos de login/senha do Work Browser para selecionar credenciais do domínio ou gerar/salvar novas senhas no cofre — sem barra de extensões e sem depender da extensão Chrome (cujo Service Worker falha no Electron 41.3.0 por ausência de `chrome.notifications`, `contextMenus`, `downloads`, `privacy`, `webNavigation`, `windows` e `permissions`).

## Arquitetura Unificada

```mermaid
flowchart LR
  UserCfg["~/.agents/config.yaml<br/>(vault_providers)"] --> Registry["src/shared/vault-providers/<br/>Registry + Contratos Agnósticos"]
  Registry --> OnePass["OnePasswordCliAdapter<br/>(op CLI + Touch ID Desktop)"]

  subgraph RamoA["Ramo A — Harness Secrets (Time / Dev)"]
    SecretsYaml[".agents/secrets.yaml<br/>(refs op:// sem valores)"] <--> SyncSvc["ExternalVaultSyncService<br/>(NestJS + tRPC)"]
    SyncSvc --> EnvFile[".agents/.env (0600)<br/>+ .env.example / .gitignore"]
    SyncSvc <--> HarnessUI["HarnessSecretsContent<br/>+ VaultProviderSyncPanel"]
  end

  subgraph RamoB["Ramo B — Work Browser (Humano)"]
    Guest["webview-guest-preload.ts<br/>(event.isTrusted, top frame)"] --> TabView["WorkBrowserTabWebview<br/>+ WorkBrowserAutofillDropdown"]
    TabView <--> AutofillIPC["work-browser-autofill-*<br/>(Electron Main IPC)"]
  end

  OnePass -->|"EnvSecretsProviderCapability"| SyncSvc
  OnePass -->|"WebLoginAutofillProviderCapability"| AutofillIPC
  AgentBridge["work-browser-bridge.ts<br/>/ SecretRuntimeResolverService"] -.->|"SEM ACESSO a logins web"| AutofillIPC
```

## Fronteiras de Segurança (Invariantes Obrigatórias)

- **Isolamento total entre logins do navegador e agentes de IA:** nenhum endpoint em `work-browser-bridge.ts` nem em `SecretRuntimeResolverService` pode listar, ler ou acionar logins web do usuário.
- **IPC confiável:** todos os handlers `work-browser-autofill-*` exigem `assertTrustedWindowSender(event)` (rejeitam chamadas originadas de `<webview>`), e a detecção de foco em `webview-guest-preload.ts` só dispara para `event.isTrusted === true` no frame principal (`window === window.top`).
- **Segredos nunca via `argv` nem logs:** criação e edição usam JSON via `stdin` (`op item create -` / `op item edit <id>`); pull em lote usa `op inject` via `stdin` com sentinelas aleatórias por execução (1 único prompt Touch ID por sync); nunca usar `shell: true`; nunca registrar valores em logs.
- **Proteção contra sobrescrita de passkeys:** antes de editar item existente via template JSON no `op`, inspecionar se contém passkey (conforme aviso do `op item edit --help`) e bloquear/avisar em vez de sobrescrever.
- **Sem spam de Touch ID:** o Work Browser nunca dispara `op` ao carregar páginas; só desbloqueia quando o usuário clica em "Desbloquear 1Password" no dropdown, mantendo apenas **metadados** (`id`, `title`, `username`, `urls`, `vaultId`, `hasTotp` — nunca senhas) em cache de memória com TTL de 5 minutos e botão de bloquear.

---

## Fase 1 — Núcleo Agnóstico de Provedores de Cofre + Adaptador 1Password (`op` CLI)

**Objetivo:** estabelecer contratos agnósticos, schemas de configuração do usuário e o driver `1Password (op CLI)` reutilizável tanto pelo backend NestJS (Bun) quanto pelo Electron Main (Node.js), respeitando `dependency-cruiser.cjs` e `electron-builder.yml` (sem dependência nativa no bundle Electron).

### Arquivos e Alterações

- **[NEW] `src/shared/vault-providers/vault-provider.types.ts`** *(browser-safe, zero imports `node:*`)*
  - Schemas Zod e tipos: `VaultProviderType` (`'1password_cli'`, extensível para `'bitwarden_cli' | 'doppler_cli' | 'keychain'`), `VaultProviderConfig`, `VaultProviderCapabilities` (`{ envSecrets: boolean; webLoginAutofill: boolean; pushSecrets: boolean; passwordGeneration: boolean }`), `VaultProviderHealth` (`status: 'ready' | 'locked' | 'not_installed' | 'desktop_integration_disabled' | 'error'`, `version?`, `accounts?`, `message?`), `VaultSummary`, `VaultItemSummary`, `VaultFieldSummary`, `EnvSecretResolutionResult`, `WebLoginCandidate` (sem senha), `WebLoginCredentials` (`username`, `password`, `totp?`), `CreateWebLoginInput`, `PasswordRecipe`.
  - Interfaces segregadas de capacidade:
    - `VaultProviderAdapter`: `id`, `type`, `capabilities`, `probeHealth()`, `listVaults()`.
    - `EnvSecretsProviderCapability`: `listItems(vaultId?)`, `getItemFields(itemId, vaultId?)`, `resolveReferences(refs: Record<string, string>)`, `upsertSecret(input)`.
    - `WebLoginAutofillProviderCapability`: `listLoginMetadata(vaultId?)`, `getLoginCredentials(itemId, vaultId?)`, `createLogin(input)`, `generatePassword(recipe?)`.
- **[NEW] `src/shared/vault-providers/vault-reference.ts`**
  - Parser/validador estrito de URIs (`op://<vault>/<item>/<field>` ou `op://<vault>/<item>/<section>/<field>`), rejeitando caracteres de controle, `\r`, `\n`, `{{` e `}}` para impedir template injection no `op inject`.
  - Matcher de URL/domínio seguro para logins web (`matchLoginUrl(pageUrl, candidateUrls)`): exige `https:` ou `http://localhost` / `http://127.0.0.1`, compara hostname exato ou subdomínio válido (nunca substring solta como `evil-github.com` casando `github.com`) e retorna score de relevância (`exact host > subdomain > registrable domain`).
- **[NEW] `src/shared/vault-providers/cli-binary-resolver.ts`**
  - Resolve o executável (`op`) nesta ordem: `binaryPath` explícito → `PATH` → caminhos canônicos por SO (`/opt/homebrew/bin/op`, `/usr/local/bin/op`, `~/.local/bin/op`, equivalentes Windows/Linux), essencial para `.dmg` notarizado onde o `PATH` herdado do macOS é mínimo.
- **[NEW] `src/shared/vault-providers/adapters/onepassword-cli.adapter.ts`**
  - Implementa `VaultProviderAdapter & EnvSecretsProviderCapability & WebLoginAutofillProviderCapability` usando exclusivamente `node:child_process` `execFile` (sem `shell: true`), com timeout e `maxBuffer` controlados.
  - `probeHealth()`: `op --version` + `op account list --format json` (classifica `not_installed`, `desktop_integration_disabled`, `locked`, `ready`).
  - `resolveReferences(refs)`: monta template em memória com sentinelas aleatórias de 128 bits (`===<nonce>:<idx>:START===`) e envia via `stdin` para `op inject` em **uma única invocação** (1 Touch ID), preservando valores multilinha (ex.: chaves PEM).
  - `listLoginMetadata(vaultId?)`: `op item list --categories Login --format json` (retorna apenas `id`, `title`, `urls`, `additional_information`, `vault`).
  - `getLoginCredentials(itemId, vaultId?)`: `op item get <itemId> --vault <vaultId> --format json --reveal` (extrai `username`, `password` e `totp` quando presente).
  - `createLogin(input)`: envia template JSON de categoria `LOGIN` via `stdin` para `op item create - --format json --reveal` (nunca passa senha em `argv`); suporta `--generate-password` quando o usuário opta por gerar senha.
  - `upsertSecret(input)`: para push de `.agents/.env`, cria/atualiza item (`API Credential` / `Secure Note` / `Password`) via JSON em `stdin`, verificando ausência de passkeys antes de usar `op item edit`.
- **[NEW] `src/shared/vault-providers/vault-provider.registry.ts`**
  - Registry/factory agnóstico que instancia adaptadores a partir de `VaultProvidersUserConfig` e expõe `getEnvProvider(...)` e `getBrowserAutofillProvider(...)`.
- **[MODIFY] `src/server/shared/dotagents/dotagents-user-config.schema.ts`**
  - Estender `UserAgentsConfigSchema` com campo opcional `vault_providers` (`default_env_provider`, `default_browser_provider`, `providers: VaultProviderConfig[]`), preservando compatibilidade retroativa com `~/.agents/config.yaml` existentes.
- **[MODIFY] `src/server/lilka/user-settings/domain/services/user-config-file.service.ts`**
  - Adicionar `getVaultProvidersConfig()` e `saveVaultProvidersConfig(...)` persistindo em `~/.agents/config.yaml`.

### Critérios de Validação da Fase 1

- Testes unitários em `test/unit/shared/vault-providers/`: parser/validador de `op://`, matcher de URL (casos válidos e spoofed), construção/parsing do lote `op inject` com valores multilinha, execução mockada do `OnePasswordCliAdapter` garantindo zero senhas em `argv` e detecção de `not_installed`/`locked`.
- `rtk bun run typecheck` e `depcruise` sem violações de camada.

---

## Fase 2 — Harness Secrets + `.agents/secrets.yaml` + Sync com `.agents/.env`

**Objetivo:** permitir que indivíduos e times versionem mapeamentos de secrets no repositório (`.agents/secrets.yaml`, sem valores) e sincronizem explicitamente com `<project>/.agents/.env` na aba **Harness › Secrets**, mantendo compatibilidade com `LocalSecretVaultService` e `SecretRuntimeResolverService`.

### Arquivos e Alterações

- **[NEW] `src/server/shared/dotagents/dotagents-secrets-manifest.schema.ts`** e export em `src/server/shared/dotagents/index.ts`
  - Schema Zod + codec YAML para `<project>/.agents/secrets.yaml`:
    - `version: 1`, `provider?: string`, `vault?: string`, `entries: Record<EnvKey, { ref: string; provider?: string; required?: boolean; description?: string }>`.
  - Validação estrita rejeitando valores suspeitos de segredo em texto plano (aceita apenas referências com esquema conhecido: `op://...`, `bw://...`, etc.).
- **[NEW] `src/server/lilka/secrets/domain/services/external-vault-sync.service.ts`**
  - Lê/grava `.agents/secrets.yaml` do projeto reutilizando `LocalSecretVaultService.resolveProjectEnvPaths`.
  - `getProviderStatuses()` e `saveProviderConfig(...)` delegando a `UserConfigFileService`.
  - `listVaults(providerId)`, `listVaultItems(providerId, vaultId)`, `listItemFields(providerId, itemId, vaultId)` para o picker interativo na UI.
  - `getProjectSyncStatus(principalId, projectId)`: cruza `.agents/secrets.yaml`, `.agents/.env.example` e `.agents/.env` retornando por chave: `synced | missing_local | unmapped_local | missing_mapping` (sem expor valores).
  - `pullProjectSecrets(principalId, projectId, keys?)`: resolve em lote via `EnvSecretsProviderCapability.resolveReferences(...)` (1 prompt Touch ID) e persiste atomicamente em `<project>/.agents/.env` (`0600`), atualiza `.agents/.env.example` e garante `.env` em `.agents/.gitignore` via `LocalSecretVaultService.upsertUserProjectSecrets(...)`.
  - `pushProjectSecret(principalId, projectId, { key, providerId, vaultId, itemId?, itemTitle?, fieldLabel? })`: lê valor de `.agents/.env`, envia via `upsertSecret` (`stdin` JSON) e grava o `ref` resultante em `.agents/secrets.yaml`.
  - `bindProjectSecret(principalId, projectId, { key, ref, provider?, required? })` e `unbindProjectSecret(...)`: atualiza `.agents/secrets.yaml` e `.agents/.env.example`.
- **[NEW] `src/server/lilka/secrets/inbound/dtos/vault-provider.dto.ts`** e **[NEW] `src/server/lilka/secrets/inbound/routers/vault-provider.router.ts`**
  - Router tRPC `vaultProviderRouter` registrado em `src/server/lilka/secrets/secrets.module.ts` (e `src/server/lilka/app.module.ts`, se necessário) + regeneração do cliente via `rtk bun run generate`.
- **[NEW] `src/client/lilka/features/projects/harness/sections/VaultProviderSyncPanel.tsx`** (e CSS module)
  - Integrado em `src/client/lilka/features/projects/harness/sections/HarnessSecretsContent.tsx`:
    - Cartão de conexão do provedor de cofre (status em tempo real do 1Password/`op` CLI, conta, cofre padrão, botão Testar conexão e instruções caso `op` não esteja instalado ou a integração com o app Desktop esteja desligada).
    - Bloco de sincronização `.agents/secrets.yaml` ↔ `.agents/.env`: lista chaves mapeadas vs faltantes, botão **"Sincronizar do Cofre → .agents/.env"** (pull com contagem de chaves atualizadas), picker para vincular chaves do `.agents/.env.example` a itens/campos do 1Password e ação explícita **"Enviar para Cofre"** por chave local.
- **[MODIFY] `src/client/lilka/i18n/en.ts`, `src/client/lilka/i18n/pt.ts`, `src/client/lilka/i18n/es.ts`**
  - Paridade completa de chaves i18n nos 3 idiomas para provedor de cofre e sincronização `.agents/secrets.yaml`.

### Critérios de Validação da Fase 2

- Testes unitários de `dotagents-secrets-manifest.schema.ts` (rejeita texto plano, aceita `op://`) e `ExternalVaultSyncService` (pull grava `.env` com `0600` e atualiza `.env.example`/`.gitignore`; push atualiza `secrets.yaml` sem vazar valor em logs).
- Teste DOM de `HarnessSecretsContent` / `VaultProviderSyncPanel`.
- `rtk bun run generate:check`, `rtk bun run typecheck` e `rtk bun run lint`.

---

## Fase 3 — Dropdown Inline de Autofill e Criação de Senha no Work Browser

**Objetivo:** entregar o dropdown inline direto nos campos de usuário/senha das abas `<webview>` do Work Browser — selecionar login do domínio, preencher automaticamente (usuário + senha + opção de OTP) ou gerar e salvar nova senha no cofre — sem barra de extensões.

### Arquivos e Alterações

- **[NEW] `src/client/lilka/electron/work-browser-autofill-ipc.ts`**
  - Canais IPC dedicados: `work-browser-autofill-status`, `work-browser-autofill-list-for-url`, `work-browser-autofill-unlock`, `work-browser-autofill-lock`, `work-browser-autofill-fill`, `work-browser-autofill-create-and-fill`, `work-browser-autofill-list-vaults`, `work-browser-autofill-generate-password`.
  - Todos exigem `assertTrustedWindowSender(event)` (rejeitam chamadas do guest `<webview>`).
  - Cache em memória **somente de metadados** (TTL 5 min, limpo em `powerMonitor.on('lock-screen')`, `work-browser-autofill-lock` e `before-quit`) para evitar Touch ID repetido.
  - Em `fill` e `create-and-fill`: resolve a credencial sob demanda no Electron Main, obtém o `WebContents` do guest via `resolveWorkBrowserWebContents(projectId, tabId)`, valida que a URL atual ainda corresponde ao `origin` esperado antes de preencher (defesa contra race condition de navegação), envia para o preload do guest via mensagem interna (ou `executeJavaScript` isolado sem vazar no console/histórico) e descarta imediatamente da memória.
  - **Zero integração com `work-browser-bridge.ts`.**
- **[MODIFY] `src/client/lilka/electron/main.ts`, `src/client/lilka/electron/preload.ts`, `src/client/lilka/types/electron.d.ts`**
  - Registrar/desregistrar `registerWorkBrowserAutofillIpcHandlers()` e `unregisterWorkBrowserAutofillIpcHandlers()` no ciclo de vida do app.
  - Expor `window.electronAPI.workBrowserAutofill` tipado em `preload.ts` e `electron.d.ts`.
- **[MODIFY] `src/client/lilka/features/projects/views/browser/workBrowserProfile.types.ts` e `src/client/lilka/features/projects/views/browser/profile/ProfileOverviewTab.tsx`** (ou `WorkBrowserProfilePanel.tsx`)
  - Adicionar preferência opcional `autofillEnabled` no perfil do Work Browser (default `true` quando houver provedor conectado) + atalho rápido para configurar o provedor de cofre.
- **[MODIFY] `src/client/lilka/electron/webview-guest-preload.ts`**
  - Listeners de `focusin` / `click` (somente `event.isTrusted === true` e `window === window.top`) detectando campos elegíveis:
    - `password`: `input[type="password"]` (distingue `autocomplete="new-password"` / heurística de cadastro vs login).
    - `username`: `input[type="email"]`, `autocomplete="username"`, ou `input[type="text"]` no mesmo `<form>` / container de um `input[type="password"]`.
  - Atribui token efêmero de sessão ao campo focado, lê `getBoundingClientRect()` e `formContext` (presença de username/password irmãos e valor atual de username se já digitado) e envia via `ipcRenderer.sendToHost('work-browser-autofill-focus', ...)`, limpando em `blur` / `scroll` / `pagehide` / `Escape`.
  - Listener `ipcRenderer.on('work-browser-autofill-apply', ...)` para preencher username + password (e confirmação quando aplicável) usando `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set` + `dispatchEvent(new Event('input', { bubbles: true }))` + `new Event('change', { bubbles: true })` (compatível com React/Vue/Angular).
- **[NEW] `src/client/lilka/features/projects/views/browser/WorkBrowserAutofillDropdown.tsx`** (e CSS module)
  - Overlay flutuante no **host React** (fora do DOM do site), posicionado via `translateGuestRect` de `WorkBrowserTabWebview.tsx` com flip automático para cima próximo à borda inferior.
  - Estados:
    - **Cofre bloqueado:** botão **"Desbloquear 1Password (Touch ID)"** + busca sob demanda.
    - **Cofre desbloqueado:** logins compatíveis com o domínio atual (título + username + badge do cofre + atalho OTP se existir), busca rápida para outros domínios (SSO/alias) e botão **"Criar e salvar nova senha"** (destacado em `new-password`).
    - **Modo Criar Senha (inline):** título (pré-preenchido com hostname/título), usuário (pré-preenchido se digitado), seletor de cofre padrão, gerador de senha com regenerar/copiar e botão **"Salvar no 1Password e preencher"**.
  - Navegação por teclado (`ArrowUp`, `ArrowDown`, `Enter`, `Escape`) e fechamento ao trocar de aba ou navegar.
- **[MODIFY] `src/client/lilka/features/projects/views/browser/WorkBrowserTabWebview.tsx` e `WorkBrowserPanel.tsx`**
  - Capturar `work-browser-autofill-focus` / `work-browser-autofill-dismiss` no `onIpcMessage` do `<webview>`, traduzir coordenadas com `translateGuestRect` e montar `<WorkBrowserAutofillDropdown />` ancorado na aba ativa.
- **[MODIFY] `src/client/lilka/i18n/en.ts`, `src/client/lilka/i18n/pt.ts`, `src/client/lilka/i18n/es.ts`**
  - Paridade completa das novas chaves de UI do dropdown de autofill.

### Critérios de Validação da Fase 3

- Testes unitários de detecção de campos e preenchimento React-compatible (`webview-guest-preload`), verificação de `origin` antes do `fill` no IPC, bloqueio de chamadas originadas de `webview` (`assertTrustedWindowSender`) e limpeza do cache de metadados ao bloquear.
- Teste DOM de `WorkBrowserAutofillDropdown` (estados `locked`, lista filtrada, modo criar senha, navegação por teclado e `Escape`).
- Smoke E2E / manual assistido no Electron desktop (`rtk bun run dev:electron`): abrir página de login e cadastro no Work Browser, acionar dropdown → Touch ID → preencher login existente + criar nova senha e confirmar o item salvo no 1Password.

---

## Extensibilidade Futura (Outros Provedores de Cofre)

Adicionar **Bitwarden (`bw` CLI)**, **macOS Keychain (`security`)**, **Doppler (`doppler` CLI)** ou **Infisical** exigirá apenas criar um novo arquivo em `src/shared/vault-providers/adapters/` implementando `EnvSecretsProviderCapability` e/ou `WebLoginAutofillProviderCapability` e registrá-lo em `vault-provider.registry.ts` — sem alterar a UI de sincronização nem o dropdown do Work Browser.

---

## Definição de Feito (DoD)

- [x] Núcleo agnóstico em `src/shared/vault-providers/` + `OnePasswordCliAdapter` funcional com Touch ID e zero senhas em `argv`/logs.
- [x] `.agents/secrets.yaml` versionável sem texto plano + Sync (pull/push) para `.agents/.env` (`0600`, `.gitignore` garantido) funcionando na tela `Harness › Secrets`.
- [x] Dropdown inline nativo no Work Browser para selecionar logins do domínio e criar/salvar novas senhas no 1Password, sem barra de extensões.
- [x] Isolamento comprovado entre autofill humano e bridge de agentes (`work-browser-bridge.ts` sem acesso a credenciais; `assertTrustedWindowSender` + `event.isTrusted` + verificação de `origin`).
- [x] `rtk bun run generate`, `rtk bun run typecheck`, `rtk bun run lint`, `depcruise` (`bun run check`), paridade i18n (`en`/`pt`/`es`) e suítes unitárias/DOM passando sem regressões.
