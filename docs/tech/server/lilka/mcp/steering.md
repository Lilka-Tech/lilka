# MCP

## Stack
<!-- Libs used in this module beyond the standard stack -->
- HTTP client for external MCP server communication
- `LoggerContract` for logging MCP operations

## Environment Variables
<!-- Env vars this module requires -->
- No module-specific environment variables

## External Integrations
<!-- APIs, services, protocols this module communicates with -->
- External MCP servers via HTTP (Model Context Protocol endpoints)

## Ports Used
<!-- Which shared ports this module uses (HttpPort, AmqpPort, etc.) -->
- `LoggerContract` -- logs MCP server communication and errors
- No other specific ports.
