# console

## Purpose
Power-user surface for building, inspecting, and publishing agencies and agents — the workbench side of lilka.

## Responsibilities
- Browse and edit agencies as visual DAGs (nodes, edges, parallel containers)
- Browse and configure agents (model, prompt, skills, tools, parameters)
- Execute agencies and follow their runs on a live kanban with per-step streaming
- Track agency versions over time and revert when needed
- Discover, install, and publish agencies, agents and skills through the marketplace
- Browse and install appearance extensions (color themes, icon themes) through the Appearance Marketplace

## User Interactions
- Select an agency from the sidebar → inspect/edit its flow in the Editor tab
- Switch to Execução tab to watch runs progress in real time; click a step to open the stream drawer
- Switch to Versões tab to view the timeline and revert to a past snapshot
- Navigate to Agentes section to configure individual agents across 5 tabs (Config, Prompt, Skills, Playground, Runs)
- Navigate to Marketplace section to install packages or publish your own
- Navigate to Settings → Aparência to configure color themes, icon themes per space, and workspace layout
- Scroll to the Marketplace section within Aparência to browse, search, filter, and install appearance extensions
- Use 'Importar local' to install a local VSIX or folder-based appearance extension

## User Stories
- "As a builder I compose a pipeline of agents and run it, seeing each hand-off live."
- "As a reviewer I compare two versions of an agency and revert if the newer one regressed."
- "As a publisher I share my agency on the marketplace and earn from installs."
- "As a user I browse the Appearance Marketplace, filter by icon themes, and install a local catalog pack to customize my workspace."
