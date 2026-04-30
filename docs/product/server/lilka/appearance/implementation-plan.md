# Appearance Extensions — Implementation Plan

Plan to resolve known limitations, mitigate identified risks, and implement improvements observed during feature integration and QA.

Organized in 8 independent epics, prioritized by impact and risk.

---

## Épico 1 — Desacoplamento MarketplaceProxy ↔ AppearanceService ✅ DONE

**Prioridade:** Alta
**Risco mitigado:** Acoplamento concreto entre bounded contexts
**Esforço:** Pequeno (1 sessão)
**Status:** DONE — `AppearanceArtifactImporterContract` was created, `AppearanceModule` exports only contracts, `MarketplaceHttpAdapter` injects the contract.

### Contexto

`MarketplaceHttpAdapter` importa `AppearanceService` diretamente em vez de um contract. O método `importMarketplaceArtifact()` não está exposto em nenhum dos contracts existentes. O `AppearanceModule` exporta o service concreto junto com os contracts, permitindo que consumidores externos ignorem a abstração.

### Tarefas

1. **Criar contract `AppearanceArtifactImporterContract`**
   - Arquivo: `src/server/lilka/appearance/domain/contracts/appearance-artifact-importer.contract.ts`
   - Método: `importMarketplaceArtifact(artifact, sourceListingId?): Promise<{ type, id, warnings }>`
   - Método: `importLocalAppearanceExtension(input): Promise<{ extension, warnings }>`

2. **Implementar o contract em `AppearanceService`**
   - Adicionar `implements AppearanceArtifactImporterContract` na classe
   - Os métodos já existem, só precisa declarar a interface

3. **Registrar no módulo**
   - Em `appearance.module.ts`, adicionar provider: `{ provide: AppearanceArtifactImporterContract, useExisting: AppearanceService }`
   - Adicionar `AppearanceArtifactImporterContract` ao array `exports`
   - Remover `AppearanceService` do array `exports`

4. **Atualizar `MarketplaceHttpAdapter`**
   - Trocar `import { AppearanceService }` por `import { AppearanceArtifactImporterContract }`
   - Injetar `AppearanceArtifactImporterContract` no constructor em vez de `AppearanceService`

5. **Atualizar `MarketplaceProxyModule`**
   - Verificar que o import de `AppearanceModule` continua no array `imports` (já está)
   - Nenhuma outra mudança necessária — o NestJS resolve o contract via DI

6. **Testes**
   - Atualizar mocks nos testes de marketplace-proxy para usar o contract
   - Verificar que `bun run typecheck` e `bun run test` passam

### Critério de aceite

- `AppearanceModule.exports` não contém `AppearanceService` (apenas contracts)
- `MarketplaceHttpAdapter` não importa nada de `appearance/domain/use-cases/`
- Build e testes passam

---

## Épico 2 — Eliminação do Dual Icon Resolution Path

**Prioridade:** Alta
**Risco mitigado:** Componente futuro usar `WorkspacePreferencesContext.fileIconFor` sem respeitar overrides por espaço
**Esforço:** Pequeno (1 sessão)

### Contexto

`WorkspacePreferencesContext` expõe `fileIconFor(name, isDirectory, isExpanded)` que resolve ícones usando o icon theme global (`getActiveAppearance`). Paralelamente, `useFileSystemIconResolver(space)` resolve usando `getEffectiveIconThemeForSpace(space)`, que respeita overrides por espaço (Code/Cowork). Se um componente usar o path do context em vez do hook, os overrides por espaço são ignorados silenciosamente.

### Tarefas

1. **Remover `fileIconFor` do `WorkspacePreferencesContext`**
   - Remover o `useCallback` de `fileIconFor` do provider
   - Remover do `useMemo` value e da interface `WorkspacePreferencesContextValue`
   - Remover o import de `resolveAppearanceFileIcon` do context

2. **Auditar consumidores de `fileIconFor` do context**
   - Buscar todos os usos de `useWorkspacePreferences().fileIconFor`
   - Substituir por `useFileSystemIconResolver(space)` com o space correto
   - Se algum consumidor não tem noção de space, usar `'default'`

3. **Documentar no steering**
   - Adicionar regra no `docs/product/server/lilka/appearance/steering.md`: "Para resolver ícones de arquivo, sempre usar `useFileSystemIconResolver(space)` do feature `appearance/hooks`. Nunca duplicar lógica de resolução em contexts ou componentes."

4. **Testes**
   - Verificar que nenhum componente quebra após a remoção
   - `bun run typecheck` e `bun run build:client` passam

### Critério de aceite

- `WorkspacePreferencesContext` não expõe `fileIconFor`
- Todos os consumidores usam `useFileSystemIconResolver(space)`
- Nenhum import de `iconThemeResolver` fora de `features/appearance/`

---

## Épico 3 — Hardening SVG Safety ✅ DONE

**Prioridade:** Média
**Risco mitigado:** Edge cases de SVG malicioso em extensões importadas
**Esforço:** Pequeno (1 sessão)
**Status:** DONE — SVG safety regex expanded with `xlink:href`, `<use>`, and CSS `url()` patterns. Extracted to `SVG_UNSAFE_PATTERN` constant. Unit tests added covering all vectors.

### Contexto

O `assertSafeSvg()` bloqueia `<script>`, event handlers (`on*=`), `<foreignObject>` e `href` externo. Porém não cobre `xlink:href` com referências externas, `<use>` referenciando SVGs externos, e CSS `url()` dentro de `<style>` inline. O risco prático é baixo (SVGs são servidos como assets estáticos), mas vale o hardening para defense-in-depth.

### Tarefas

1. **Expandir regex em `assertSafeSvg()`**
   - Arquivo: `src/server/lilka/appearance/outbound/adapters/appearance-extension-filesystem.adapter.ts`
   - Adicionar ao regex:
     - `xlink:href\s*=\s*["'](?:https?:|file:|data:|//)` — bloqueia xlink:href externo
     - `<use\b[^>]*href\s*=\s*["'](?:https?:|file:|data:|//)` — bloqueia `<use>` com referência externa
     - `url\s*\(\s*["']?(?:https?:|file:|data:|//)` — bloqueia CSS `url()` com referência externa

2. **Extrair regex para constante nomeada**
   - Criar `SVG_UNSAFE_PATTERN` como constante de classe ou módulo para legibilidade

3. **Testes unitários**
   - Criar `test/unit/server/lilka/modules/appearance/outbound/adapters/svg-safety.test.ts`
   - Casos: SVG limpo passa, `<script>` bloqueia, `xlink:href="https://..."` bloqueia, `<use href="https://...">` bloqueia, `url(https://...)` em style bloqueia, `xlink:href="#local"` passa (referência interna)

### Critério de aceite

- Regex expandido cobre os 3 edge cases
- Testes unitários cobrem todos os vetores
- SVGs com referências internas (`#id`) continuam passando

---

## Épico 4 — Product Icon Themes

**Prioridade:** Média
**Limitação resolvida:** Product icon themes registrados mas não aplicados
**Esforço:** Médio (2-3 sessões)

### Contexto

O sistema já registra product icon themes na importação de extensões e os lista via `listAvailableProductIconThemes()`. Porém não há mecanismo para aplicá-los. Product icon themes substituem os ícones de UI do produto (sidebar, activity bar, status bar) — diferente de file icon themes que afetam apenas o explorer.

### Tarefas

1. **Definir schema de aplicação**
   - Adicionar `productIconThemeId` ao `AppearanceSettings` (já existe no schema como optional)
   - Verificar que `updateAppearanceSettings` já persiste `productIconThemeId` (já faz)

2. **Criar `AppearanceProductIconResolverService`**
   - Arquivo: `src/server/lilka/appearance/domain/services/appearance-product-icon-resolver.service.ts`
   - Método: `getEffectiveProductIconTheme(): Promise<ProductIconThemeManifest | null>`
   - Resolve o theme ativo a partir de `settings.productIconThemeId`

3. **Criar endpoint tRPC**
   - `getEffectiveProductIconTheme` no `AppearanceRouter`
   - Output: `ProductIconThemeManifestSchema.nullable()`

4. **Criar hook client**
   - `useProductIconTheme()` em `src/client/lilka/features/appearance/hooks/`
   - Retorna o manifest do product icon theme ativo ou null

5. **Integrar na UI do Console**
   - Adicionar select de product icon theme no `AppTab.tsx`
   - Seção separada ou dentro da seção de ícones

6. **Aplicar no client**
   - Criar componente `ProductIconProvider` que injeta CSS font-face e classes
   - Ou: mapear product icon IDs para componentes Lucide existentes como fallback

7. **Remover warning de "not applied yet"**
   - Em `appearance-extension-filesystem.adapter.ts`, remover o warning condicional

### Critério de aceite

- Product icon theme pode ser selecionado no Console
- Ícones de UI refletem o theme selecionado
- Fallback para ícones Lucide quando nenhum product icon theme está ativo

---

## Épico 5 — Color Theme Preview

**Prioridade:** Média
**Limitação resolvida:** Sem preview visual de color themes antes de aplicar
**Esforço:** Pequeno (1 sessão)

### Contexto

Atualmente o usuário precisa selecionar um color theme para ver seu efeito. Não há preview inline mostrando as cores antes de aplicar. O schema `ColorThemeManifest` já suporta `preview: { background, foreground, accent }` e os temas do catálogo local já populam esse campo.

### Tarefas

1. **Criar componente `ColorThemeSwatch`**
   - Arquivo: `src/client/lilka/features/console/views/SettingsView/tabs/ColorThemeSwatch.tsx`
   - Props: `preview: { background?, foreground?, accent? } | undefined`
   - Renderiza 3 círculos coloridos (bg, fg, accent) lado a lado
   - Fallback: ícone genérico quando preview é undefined

2. **Integrar no select de color theme**
   - No `AppTab.tsx`, substituir o `<select>` de color theme por um componente customizado
   - Cada option mostra: swatch + label + source info
   - Alternativa mais simples: manter o `<select>` e adicionar um swatch ao lado mostrando o tema atualmente selecionado + o tema em hover/focus

3. **Integrar nos cards do Marketplace**
   - No `AppearanceMarketplaceCard`, quando a extensão tem color themes, mostrar swatches das cores de preview

4. **Garantir que todos os temas têm preview**
   - No `AppearanceColorThemeResolverService.resolve()`, o preview já é gerado automaticamente a partir dos tokens resolvidos
   - Verificar que temas importados via VSIX também geram preview

### Critério de aceite

- Color themes mostram swatch de 3 cores (bg, fg, accent) no select e/ou nos cards
- Temas sem preview mostram fallback visual
- Nenhuma mudança no fluxo de seleção — preview é apenas visual

---

## Épico 6 — Open VSX Adapter

**Prioridade:** Baixa
**Limitação resolvida:** Placeholder "Coming soon" para extensões Open VSX
**Esforço:** Grande (3-5 sessões)

### Contexto

O catálogo local lista extensões Open VSX como "Coming soon — Open VSX adapter". Para implementar, é necessário um adapter outbound que consulte a API REST do Open VSX, baixe extensões VSIX, e as processe pelo pipeline existente de importação.

### Tarefas

1. **Pesquisar API Open VSX**
   - Endpoint: `https://open-vsx.org/api/`
   - Documentar endpoints relevantes: search, download VSIX
   - Verificar rate limits e termos de uso

2. **Criar `OpenVsxAppearanceMarketplaceCatalogAdapter`**
   - Arquivo: `src/server/lilka/appearance/outbound/adapters/open-vsx-appearance-marketplace-catalog.adapter.ts`
   - Implementa `AppearanceMarketplaceCatalogContract`
   - `listAppearanceExtensions()`: busca extensões com categoria `Themes` e `Icon Themes`
   - `findInstallCandidate()`: baixa o VSIX para temp dir e delega para `AppearanceExtensionPackageInstallerContract`

3. **Criar `OpenVsxHttpPort`**
   - Arquivo: `src/server/lilka/appearance/domain/contracts/open-vsx-http.contract.ts`
   - Abstrai chamadas HTTP para o Open VSX (testabilidade)

4. **Integrar no `CompositeAppearanceMarketplaceCatalogAdapter`**
   - Adicionar o Open VSX adapter como source no composite
   - Ou: trocar o `LocalAppearanceMarketplaceCatalogAdapter` pelo composite no module

5. **Atualizar `appearance.module.ts`**
   - Registrar o novo adapter
   - Configurar o composite com [local, open-vsx] como sources

6. **Configuração**
   - Adicionar env var `OPEN_VSX_ENABLED=true|false` (default false)
   - Adicionar env var `OPEN_VSX_BASE_URL` (default `https://open-vsx.org/api`)

7. **Filtro de segurança**
   - Extensões baixadas do Open VSX passam pelo mesmo pipeline de `installLocalPackage`
   - BLOCKED_MANIFEST_FIELDS, ALLOWED_CONTRIBUTES, SVG safety — tudo se aplica

8. **Cache**
   - Cache em memória ou SQLite para listagem (TTL 1h)
   - Evitar chamadas repetidas à API externa

9. **Testes**
   - Unit tests com mock HTTP
   - Integration test com fixture VSIX

10. **Remover placeholders**
    - Remover entradas "Coming soon — Open VSX adapter" do `LocalAppearanceCatalogData`

### Critério de aceite

- Extensões Open VSX aparecem no marketplace de appearance
- Instalação baixa VSIX, processa pelo pipeline existente, registra temas
- Nenhum código de extensão é executado
- Feature flag permite desabilitar

---

## Épico 7 — Lilka Marketplace Adapter para Appearance

**Prioridade:** Baixa
**Limitação resolvida:** Placeholder "Coming soon" para extensões do Lilka Marketplace
**Esforço:** Médio (2-3 sessões)

### Contexto

O Lilka Marketplace já existe como servidor separado (porta 3001) e o `MarketplaceHttpAdapter` já sabe instalar artifacts de tipo `theme` e `iconTheme`. O que falta é um adapter específico de appearance que consulte o marketplace para listar extensões visuais disponíveis.

### Tarefas

1. **Criar `LilkaMarketplaceAppearanceAdapter`**
   - Arquivo: `src/server/lilka/appearance/outbound/adapters/lilka-marketplace-appearance-catalog.adapter.ts`
   - Implementa `AppearanceMarketplaceCatalogContract`
   - Usa o tRPC client do marketplace (já existe em `marketplace-proxy/outbound/trpc/`)
   - `listAppearanceExtensions()`: filtra listings por type `theme` ou `iconTheme`
   - `findInstallCandidate()`: baixa o artifact e monta o `InstalledAppearanceExtension`

2. **Evitar dependência circular**
   - O adapter vive em `appearance/outbound/`, não em `marketplace-proxy/`
   - Usa o tRPC client diretamente (não depende de `MarketplaceProxyModule`)
   - Alternativa: criar um port HTTP genérico em `shared/ports/` para o marketplace

3. **Integrar no composite**
   - Adicionar como terceiro source: [local, open-vsx, lilka-marketplace]

4. **Configuração**
   - Reutilizar `MARKETPLACE_API_URL` já existente
   - Adicionar `LILKA_MARKETPLACE_APPEARANCE_ENABLED=true|false`

5. **Testes**
   - Unit tests com mock tRPC client
   - Verificar que artifacts de tipo `theme`/`iconTheme` são convertidos corretamente

6. **Remover placeholders**
   - Remover entradas "Coming soon — Lilka Marketplace" do `LocalAppearanceCatalogData`

### Critério de aceite

- Extensões publicadas no Lilka Marketplace aparecem no marketplace de appearance
- Instalação funciona end-to-end
- Sem dependência circular entre appearance e marketplace-proxy

---

## Épico 8 — Loading States e UX Polish ✅ DONE

**Prioridade:** Baixa
**Observação resolvida:** Loading states usam apenas disabled controls sem feedback visual
**Esforço:** Pequeno (1 sessão)
**Status:** DONE — `SettingsSkeleton` and `MarketplaceSkeleton` components created. Keyboard focus management added to `SettingsView` tabs.

### Tarefas

1. **Criar componente `SettingsSkeleton`**
   - Skeleton animado para as seções de color theme, icon theme e layout
   - Usar CSS animation com `@keyframes` (sem dependência nova)

2. **Aplicar no `AppTab`**
   - Quando `settingsQuery.isLoading || colorThemesQuery.isLoading || iconThemesQuery.isLoading`, renderizar skeleton em vez dos selects disabled

3. **Aplicar no `AppearanceMarketplace`**
   - Quando `marketplaceQuery.isLoading`, renderizar skeleton cards em vez de grid vazio

4. **Focus management nos tabs do SettingsView**
   - Quando `setTab` é chamado via teclado (ArrowLeft/ArrowRight), mover DOM focus para o novo tab button via `ref.focus()`
   - Usar `useRef` array para os botões de tab

### Critério de aceite

- Loading state mostra skeleton animado
- Keyboard navigation entre tabs move o focus corretamente
- Nenhuma dependência nova adicionada

---

## Resumo de Priorização

| # | Épico | Prioridade | Esforço | Tipo | Status |
|---|-------|-----------|---------|------|--------|
| 1 | Desacoplamento MarketplaceProxy ↔ AppearanceService | Alta | Pequeno | Risco | ✅ DONE |
| 2 | Eliminação do Dual Icon Resolution Path | Alta | Pequeno | Risco | Pending |
| 3 | Hardening SVG Safety | Média | Pequeno | Risco | ✅ DONE |
| 4 | Product Icon Themes | Média | Médio | Limitação | Pending |
| 5 | Color Theme Preview | Média | Pequeno | UX | Pending |
| 6 | Open VSX Adapter | Baixa | Grande | Limitação | Pending |
| 7 | Lilka Marketplace Adapter | Baixa | Médio | Limitação | Pending |
| 8 | Loading States e UX Polish | Baixa | Pequeno | UX | ✅ DONE |

### Ordem sugerida de execução

**Sprint 1 (quick wins, alto impacto):** Épicos 1 ✅, 2, 3 ✅
**Sprint 2 (features visuais):** Épicos 5, 8 ✅
**Sprint 3 (feature completa):** Épico 4
**Sprint 4+ (integrações externas):** Épicos 6, 7

Epics 6 and 7 depend on product decisions about which external sources to enable.
