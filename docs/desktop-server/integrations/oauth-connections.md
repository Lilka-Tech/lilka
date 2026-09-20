# OAuth Connections

## 1. Propósito

Fluxo **OAuth** para providers suportados (GitHub Copilot, cloud providers, etc.) — init, complete e disconnect de conexões persistidas.

## 2. Entidades principais

**`OAuthConnectionEntity`** (`oauth-connections/domain/entities/oauth-connection.entity.ts`):

- `id`, `providerName`, tokens (encrypted)
- Expiry, refresh metadata, account info

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `oauthSupportedProviders` | Query | Lista providers |
| `oauthConnections` | Query | Conexões ativas |
| `initOAuthFlow` | Mutation | Inicia fluxo (URL/state) |
| `completeOAuthFlow` | Mutation | Completa com callback |
| `disconnectOAuth` | Mutation | Revoga conexão |

## 4. Fluxos de execução

1. Console OAuth section → `initOAuthFlow` abre browser/Electron.
2. Callback deep-link → `completeOAuthFlow` persiste tokens.
3. Providers/Models usam conexão para sync de modelos (ex.: Copilot).

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Providers | auth cloud |
| Models | `syncAccountModels` |
| Connectors | credenciais |

## 6. Arquivos-chave

- `src/server/lilka/oauth-connections/oauth-connections.module.ts`
- `src/server/lilka/oauth-connections/inbound/routers/oauth-connection.router.ts`
- `src/server/lilka/oauth-connections/domain/entities/oauth-connection.entity.ts`
