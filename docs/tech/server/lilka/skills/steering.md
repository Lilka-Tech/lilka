# Skills

## Stack
<!-- Libs used in this module beyond the standard stack -->
- Local filesystem APIs for skill file management
- Child process execution for bash scripts
- `LoggerContract` for logging skill operations

## Environment Variables
<!-- Env vars this module requires -->
- No module-specific environment variables

## External Integrations
<!-- APIs, services, protocols this module communicates with -->
- Local filesystem -- reads and manages skill files
- OS shell -- executes bash scripts defined in skills

## Ports Used
<!-- Which shared ports this module uses (HttpPort, AmqpPort, etc.) -->
- `LoggerContract` -- logs skill execution, errors, and lifecycle events
- No other specific ports.
