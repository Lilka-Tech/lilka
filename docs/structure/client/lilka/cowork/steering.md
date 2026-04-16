# Cowork

## Components
- `CoworkPage.tsx` — feature entry point
- **templates**: MainLayout
- **pages**: Workspace (with WorkspaceContext)
- **organisms**:
  - AgenciesDashboard, AgencyDashboard
  - AgencyDetail (AgencyDetailPage, AgencyChat, AgencySettingsBar, DirectoryPicker, ExecutionPanel, KanbanBoard with KanbanColumn/TaskCard/TaskDetailModal/CreateTaskModal, WorkflowBuilder with WorkflowCanvas/StepNode/StepConnector/StepEditPanel/AddStepButton/ColumnBelowContent)
  - AgentDetail (AgentDetailPage, AgentConfigTab, AgentDefinitionTab, AgentTestTab)
  - AgentsDashboard
  - ChatThread (with AgentHistorySidebar)
  - CommandPalette (CommandPaletteOverlay)
  - CommandsDashboard (CommandExecutionModal)
  - CreateAgency, CreateAgent, CreateCommand
  - EditorPane (CodeEditorArea, EditorPane)
  - FileBrowser, FileTree (FileExplorerSidebar, FileTreeNode)
  - HistoryPanel
  - QuickView (QuickViewModal)
  - SettingsBalloon (GeneralSettings, ModelsSettings, McpSettings with McpForm, ProvidersSettings)
  - SettingsPanel
  - SkillsDashboard (InstalledSkills, SearchSkills, CreateSkill, SkillDetailPage, SkillIDE with SkillEditorTabs, SkillFileTree, SkillEditor, OnlineSkillDetailPage)
  - TasksDashboard
  - TriggersDashboard (TriggerDetailPage with TriggerFormFields)
  - UserProfilePage
- **molecules**: ChatResponse, CommandInputMolecule, DetailPageShell, FileItem, ModelPicker, PanelHeader, TabItem
- **atoms**: ModalityBadges

## Shared Components Used
- ChatMessage, ChatInput, ToolApproval
- Button, Input, Select, Badge, Icon, Typography, Toggle, Card
- ConfirmDialog, EmptyState, FormField, Toast
- SearchableSelect, CollapsibleBlock, Avatar, FileAttachmentChip

## Hooks
- `useKanbanTasks` — Kanban board task management
- `useAgentConfig` — agent configuration form state
- `useAgentTest` — agent test execution

## Contexts
- `WorkspaceContext` — manages workspace state, active entity, panel visibility

## tRPC Queries/Mutations
- `trpc.agency.*` — agency CRUD, execution
- `trpc.agent.*` — agent CRUD, config, test
- `trpc.skill.*` — skill CRUD, file sync, execution
- `trpc.task.*` — task CRUD, progress, Kanban
- `trpc.trigger.*` — trigger CRUD
- `trpc.command.*` — command CRUD, execution
- `trpc.mcp.*` — MCP server management
- `trpc.model.*` — model listing and capabilities
- `trpc.provider.*` — provider management
- `trpc.tool.*` — tool discovery and info
- `trpc.messages.*` — agency chat
- `trpc.userSettings.*` — model preferences

## Feature Diagram
```mermaid
graph TD
  CoworkPage --> MainLayout
  MainLayout --> Workspace
  Workspace --> AgenciesDashboard
  Workspace --> AgencyDetail
  Workspace --> AgentDetail
  Workspace --> SkillsDashboard
  Workspace --> TasksDashboard
  Workspace --> TriggersDashboard
  Workspace --> CommandsDashboard
  Workspace --> SettingsBalloon
  AgencyDetail --> WorkflowBuilder
  AgencyDetail --> KanbanBoard
  AgencyDetail --> AgencyChat
  SkillsDashboard --> SkillIDE
  SkillIDE --> SkillFileTree
  SkillIDE --> SkillEditorTabs
  AgenciesDashboard --> trpc.agency.list
  TasksDashboard --> trpc.task.list
  SkillsDashboard --> trpc.skill.list
  AgentDetail --> trpc.agent.get
  SettingsBalloon --> trpc.userSettings.update
```
