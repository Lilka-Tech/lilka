# Management

## Components
- `ManagementPage.tsx` — feature entry point
- `SettingsPage/` — settings form and user profile
- `MarketplaceDashboard/` — marketplace browsing and listing views

## Shared Components Used
- Card, Button, Input, Select, FormField
- EmptyState, Toast, ConfirmDialog
- Badge, Typography, Icon
- SearchableSelect

## Hooks
- Settings form state management
- Marketplace listing query hooks

## Contexts
- Auth context
- tRPC client context

## tRPC Queries/Mutations
- `trpc.userProfile.*` — profile data
- `trpc.userSettings.*` — settings CRUD
- `trpc.marketplace.browseListings` — public listing
- `trpc.marketplace.getSellerProfile` — seller info
- `trpc.marketplace.downloadPackage` — package download

## Feature Diagram
```mermaid
graph TD
  ManagementPage --> SettingsPage
  ManagementPage --> MarketplaceDashboard
  SettingsPage --> trpc.userProfile.get
  SettingsPage --> trpc.userSettings.update
  MarketplaceDashboard --> trpc.marketplace.browseListings
  MarketplaceDashboard --> trpc.marketplace.getSellerProfile
  MarketplaceDashboard --> trpc.marketplace.downloadPackage
```
