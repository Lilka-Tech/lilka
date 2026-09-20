# ACPs

## 1. Propósito

**Agent Client Protocol** — backends alternativos de execução (Claude Code, Gemini CLI, etc.) com registry, providers locais, warm sessions, login e discovery de opções.

## 2. Entidades principais

**`AcpProviderEntity`** (`acps/domain/entities/acp-provider.entity.ts`):

- `id`, `registryId`, `command`, `args`, `env`
- Auth state, discovered options
- Registry bindings: `registryId` → `providerId`

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryRegistryBindings` | Query | Bindings registry↔provider |
| `setRegistryBinding` | Mutation | Define binding |
| `queryAcpProviders` | Query | Providers locais |
| `queryAcpRegistry` | Query | Catálogo registry |
| `queryAcpProviderById` | Query | Detalhe |
| `createAcpProvider` / `updateAcpProvider` / `deleteAcpProvider` | Mutation | CRUD |
| `installFromRegistry` | Mutation | Instala do registry |
| `loginAcpProvider` | Mutation | Inicia login |
| `testAcpProvider` | Mutation | Testa provider |
| `discoverOptions` | Query | Opções do handshake ACP |
| `ensureWarmSession` | Mutation | Mantém sessão quente |
| `releaseWarmSession` / `heartbeatWarmSession` | Mutation | Lifecycle warm session |

## 4. Fluxos de execução

1. Agent tipo ACP ou `executionSequence` com entry ACP → `AcpStreamAdapter`.
2. Warm sessions reduzem latency de handshake (`useAcpWarmSession` no client).
3. User prompts interativos via `respondAcpUserPrompt` (MessagesModule).

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Agents | executionSequence, acpOptions |
| Messages | `AcpStreamAdapter`, `AcpProcessManagerAdapter` |
| Projects | snapshot acpBindings |
| Harness | reconcile bindings |

## 6. Arquivos-chave

- `src/server/lilka/acps/acps.module.ts`
- `src/server/lilka/acps/inbound/routers/acp.router.ts`
- `src/server/lilka/acps/domain/services/acp-registry-bindings.service.ts`
- `src/server/lilka/messages/outbound/adapters/acp-stream.adapter.ts`
