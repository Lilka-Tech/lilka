# Appearance (local)

## 1. Propósito

Personalização visual **local** do app — backgrounds, icon themes e color themes. Três submódulos com routers dedicados; este documento cobre os três.

## 2. Entidades principais

- **`AppearanceBackgroundEntity`** — imagens/cores de fundo
- **`AppearanceIconEntity`** — pacotes de ícones
- **`AppearanceThemeEntity`** — temas de cor (tokens CSS)

Cada entidade suporta save, activate e delete; ícones também têm `resolveAppearanceIcons` para batch resolve.

## 3. Procedures tRPC

### Backgrounds (`appearance-background.router.ts`)

| Procedure | Descrição |
|-----------|-----------|
| `queryAppearanceBackgrounds` | Lista presets nativos instalados |
| `queryActiveAppearanceBackground` | Ativo |
| `activateAppearanceBackground` | Ativa |

Fundos são presets nativos (React Bits, padrões estáticos e **O meu passado**); cores vêm do tema ativo (`var(--lk-accent)` etc.). Criação/edição local foi removida.

### Icons (`appearance-icon.router.ts`)

| Procedure | Descrição |
|-----------|-----------|
| `queryAppearanceIcons` | Lista |
| `queryActiveAppearanceIcon` | Ativo |
| `saveAppearanceIcon` | Salva |
| `activateAppearanceIcon` | Ativa |
| `deleteAppearanceIcon` | Remove |
| `resolveAppearanceIcons` | Resolve paths batch |

### Themes (`appearance-theme.router.ts`)

| Procedure | Descrição |
|-----------|-----------|
| `queryAppearanceThemes` | Lista |
| `queryActiveAppearanceTheme` | Ativo |
| `saveAppearanceTheme` | Salva |
| `activateAppearanceTheme` | Ativa |
| `deleteAppearanceTheme` | Remove |

## 4. Fluxos de execução

1. Usuário instala pacote do marketplace (tipo `theme`/`iconTheme`) → save local → activate.
2. Electron/React aplicam tokens via CSS variables e asset paths resolvidos.
3. Delete de artefato marketplace dispara cleanup via `marketplace-catalog` (one-way coupling).

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Marketplace Catalog | instalações theme/icon |
| Cloud Appearance | publicação/browse remoto |
| Client Electron | aplicação visual |

## 6. Arquivos-chave

- `src/server/lilka/appearance-backgrounds/`
- `src/server/lilka/appearance-icons/`
- `src/server/lilka/appearance-themes/`
- `src/server/lilka/marketplace-catalog/` — instalações
