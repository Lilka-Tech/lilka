# Filesystem

## Stack
<!-- Libs used in this module beyond the standard stack -->
- Local filesystem APIs (Node.js `fs` / Bun built-ins)
- `LoggerContract` for logging filesystem operations

## Environment Variables
<!-- Env vars this module requires -->
- No module-specific environment variables

## External Integrations
<!-- APIs, services, protocols this module communicates with -->
- Local filesystem (reads, writes, watches files and directories)

## Ports Used
<!-- Which shared ports this module uses (HttpPort, AmqpPort, etc.) -->
- `LoggerContract` -- logs filesystem operations and errors
- No other specific ports.
