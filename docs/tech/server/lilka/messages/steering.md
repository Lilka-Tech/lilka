# Messages

## Stack
<!-- Libs used in this module beyond the standard stack -->
- Vercel AI SDK -- unified interface for AI provider interactions

## Environment Variables
<!-- Env vars this module requires -->
- No module-specific environment variables (provider keys handled by Providers module)

## External Integrations
<!-- APIs, services, protocols this module communicates with -->
- AI providers (OpenAI, Anthropic, etc.) via Vercel AI SDK
- Tools via `ToolDiscoveryContract`

## Ports Used
<!-- Which shared ports this module uses (HttpPort, AmqpPort, etc.) -->
- `ToolDiscoveryContract` -- discovers and invokes available tools
