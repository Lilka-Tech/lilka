# Terminal

## Stack
<!-- Libs used in this module beyond the standard stack -->
- `node-pty` or `bun-pty` -- pseudo-terminal management for OS shell interaction

## Environment Variables
<!-- Env vars this module requires -->
- No module-specific environment variables

## External Integrations
<!-- APIs, services, protocols this module communicates with -->
- OS terminal via node-pty / bun-pty

## Ports Used
<!-- Which shared ports this module uses (HttpPort, AmqpPort, etc.) -->
- `LoggerContract` -- used for logging terminal session operations
