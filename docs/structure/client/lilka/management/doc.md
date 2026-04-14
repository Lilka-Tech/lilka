# management

## Components
- `ManagementView.tsx` (entry)
- `MarketplaceDashboard.tsx`
- `SettingsPage.tsx`
- TBD: componentes por entidade ainda não extraídos em barrels

## Shared Components Used
- `@client/lilka/components/*`

## Hooks
TBD: hooks locais incompletos

## Contexts
TBD

## tRPC Queries/Mutations
- `trpc.agents.*`, `trpc.skills.*`, `trpc.providers.*`, `trpc.models.*`
- `trpc.packages.*`
- Marketplace tRPC (HTTP externo)
- `trpc.user-settings.*`, `trpc.user-profile.*`

## Feature Diagram

```mermaid
graph TD
  ManagementView --> SettingsPage
  ManagementView --> MarketplaceDashboard
  SettingsPage --> trpc.user-settings.get
  MarketplaceDashboard --> trpc.listings.list
```
