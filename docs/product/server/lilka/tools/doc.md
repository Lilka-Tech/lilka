# tools

## Purpose
Registrar e expor tools invocáveis por agentes (bash, http, filesystem, MCP-proxied) com grupos e permissões.

## Responsibilities
- Descobrir tools disponíveis no workspace
- Agrupar tools em tool-groups
- Despachar invocações com permission check
- Seed de workspace tools default

## Domain Rules
- Tools são invocáveis apenas se o agente tem permissão
- Dispatcher valida entrada antes de executar

## User Stories
TBD: user stories ainda não formalizadas para este módulo.
