# console

## Components
- `ConsolePage.tsx` — entry; mounts `ConsoleSidebar` + inner view router
- `views/AgenciesView/` — `AgenciesView`, `EditorTab`, `ExecutionTab` (+ `RunColumn`, `StepCard`, `StreamDrawer`), `VersionsTab`
- `views/AgentsView/` — `AgentsView`, `AgentConfigView`, tabs: `ConfigTab`, `PromptTab`, `SkillsTab`, `PlaygroundTab`, `RunsTab`
- `views/MarketView/` — `MarketView`, `FeatureCard`, `MarketCard`
- `views/SettingsView/` — `SettingsView` with tabs: `AppTab` (appearance), `ModelsTab`, `ProvidersTab`
- `views/SettingsView/tabs/appearance-marketplace/` — `AppearanceMarketplace`, `AppearanceMarketplaceCard`, `appearance-marketplace.utils`
- `views/SettingsView/tabs/` — `SettingsSkeleton`, `ColorThemeSwatch`

## Shared Components Used
- Atoms: `Button`, `Chip`, `Dot`, `Icon`, `Tooltip`
- Molecules: `Card`, `Field`, `Slider`, `Toggle`, `Row`, `Stat`, `Kv`, `Breadcrumb`, `TopBar`, `StatusChip`, `BlinkDots`, `MiniFlowPreview`
- Organisms: `FlowCanvas` (+ `useFlowLayout`), `InspectorPanel`
- Layouts: `ConsoleSidebar`

## Hooks
- `useFlowLayout` (organism-local) — computes node positions + parallel bounding boxes from flat steps
- tRPC-based data hooks inline via `trpc.*.useQuery`/`useMutation`/`useSubscription`

## Contexts
- Consumes `AppModeContext` (via sidebar nav) and `SettingsOverlayContext` (via gear button)

## tRPC Queries/Mutations
- `agencyRouter.queryAgencies`, `queryAgencyById`, `createAgency`, `updateAgency`, `deleteAgency`
- `stepRouter.queryStepsByAgency`, `createStep`, `updateStep`, `deleteStep`
- `agentRouter.queryAgents`, `queryAgentById`, `createAgent`, `updateAgent`, `deleteAgent`
- `modelRouter.queryModels`; `skillRouter.querySkills`; `toolRouter.queryTools`
- `taskRouter.queryTasksByAgency`, `createTask`, `subscribeToTasks`, `subscribeToTaskProgress`
- `agencyVersionRouter.queryVersionsByAgency`, `createVersion`, `revertToVersion`, `diffVersions`
- `marketplaceRouter.listListings`, `getListing`, `installPackage`, `publishListing`
- `messageRouter.stream` (Playground tab)
- `appearanceRouter.listMarketplaceAppearanceExtensions`, `installMarketplaceAppearanceExtension`, `importLocalAppearanceExtension`
- `appearanceRouter.getAppearanceSettings`, `updateAppearanceSettings`, `resetAppearanceSettings`
- `appearanceRouter.listAvailableColorThemes`, `listAvailableIconThemes`

## Feature Diagram

```mermaid
graph TD
  ConsolePage --> ConsoleSidebar
  ConsolePage --> AgenciesView
  ConsolePage --> AgentsView
  ConsolePage --> MarketView
  ConsolePage --> SettingsView
  AgenciesView --> EditorTab
  AgenciesView --> ExecutionTab
  AgenciesView --> VersionsTab
  EditorTab --> FlowCanvas
  EditorTab --> InspectorPanel
  ExecutionTab --> RunColumn
  RunColumn --> StepCard
  StepCard --> StreamDrawer
  AgentsView --> AgentConfigView
  AgentConfigView --> ConfigTab
  AgentConfigView --> PromptTab
  AgentConfigView --> SkillsTab
  AgentConfigView --> PlaygroundTab
  AgentConfigView --> RunsTab
  MarketView --> FeatureCard
  MarketView --> MarketCard
  SettingsView --> AppTab
  SettingsView --> ModelsTab
  SettingsView --> ProvidersTab
  AppTab --> AppearanceMarketplace
  AppearanceMarketplace --> AppearanceMarketplaceCard
```
