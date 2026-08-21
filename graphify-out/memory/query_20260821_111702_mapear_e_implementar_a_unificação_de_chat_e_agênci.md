---
type: "query"
date: "2026-08-21T11:17:02.354788+00:00"
question: "Mapear e implementar a unificação de Chat e Agências como Broker, preservando Cowork, Harness e integrações"
contributor: "graphify"
outcome: "useful"
source_nodes: ["ProjectBrokerPage", "ProjectWorkspaceLayout", "ElectronTitlebar", "ProjectAgenciesPage", "ChatPage", "projectWorkspaceStorage"]
---

# Q: Mapear e implementar a unificação de Chat e Agências como Broker, preservando Cowork, Harness e integrações

## Answer

Expanded from original query via vocab: [chat, agency, agencies, cowork, harness, conversation, task, project, workspace, sidebar, navigation, kanban, composer, surface, route, titlebar]. Broker became the persistent project surface. ProjectBrokerPage owns Conversas, Agências and Arquivados navigation; canonical routes use /broker with view, agency and task query parameters; legacy /chat and /agencies remain readable; stored chat/agencies tabs migrate to broker; titlebar, Harness, Inbox-facing path helpers and task deep links were updated. Backend conversation, task, streaming and workspace ownership contracts remained unchanged.

## Outcome

- Signal: useful

## Source Nodes

- ProjectBrokerPage
- ProjectWorkspaceLayout
- ElectronTitlebar
- ProjectAgenciesPage
- ChatPage
- projectWorkspaceStorage