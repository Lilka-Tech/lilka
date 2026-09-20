# Marketplace Catalog

## 1. Propósito

Catálogo **marketplace offline** no desktop — browse/download de pacotes, registro de instalações locais, publicação free Git e preview de agencies.

## 2. Entidades principais

**`MarketplaceInstallationEntity`** (`marketplace-catalog/domain/marketplace-installation.entity.ts`):

- `catalog` (`public` | `paid`), `artifactType`, `catalogId`, `version`, `digest`
- `projectScope`, `target` JSON

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `publicationRepositories` | Query | Repos Git para publicação free |
| `publishFreePackage` | Mutation | Publica pacote free |
| `listMarketplaceInstallations` | Query | Instalações locais |
| `recordMarketplaceInstallation` | Mutation | Registra/atualiza instalação |
| `forgetMarketplaceInstallation` | Mutation | Remove registro |
| `browseMarketplaceCatalog` | Query | Browse catálogo |
| `downloadMarketplacePackage` | Mutation | Download pacote |
| `previewMarketplaceAgency` | Query | Preview agency antes de instalar |
| `installGitPlugin` | Mutation | Instala plugin via Git |

## 4. Fluxos de execução

1. Market UI browse → download → `AgenciesModule.importMarketplacePackage` ou Skills/Plugins handlers.
2. `recordMarketplaceInstallation` rastreia versão/digest por projectScope.
3. Cloud marketplace entrega pacotes pagos; desktop valida e instala localmente.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Agencies | import agency packages |
| Skills | install catalog skills |
| Plugins | installGitPlugin |
| Appearance | themes/icons |
| Cloud Marketplace | entrega remota |

## 6. Arquivos-chave

- `src/server/lilka/marketplace-catalog/marketplace-catalog.module.ts`
- `src/server/lilka/marketplace-catalog/inbound/marketplace-catalog.router.ts`
- `src/server/lilka/marketplace-catalog/application/marketplace-catalog.service.ts`
