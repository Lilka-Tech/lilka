# LSP

## 1. Propósito

Integração com **Language Server Protocol** — subscription tRPC que inicia/spawna LSP para um `rootPath` + `languageId` e faz stream de mensagens JSON-RPC.

## 2. Entidades principais

**`LspEntity`** (`lsp/domain/entities/lsp.entity.ts`):

- Factory de subscription: `LspEntity.subscription(rootPath, languageId)`
- Metadados de processo LSP (não persistido como CRUD)

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `subscribeLsp` | Subscription | Stream bidirecional de mensagens LSP |

## 4. Fluxos de execução

1. Cliente editor abre arquivo → subscribe com root do projeto e languageId.
2. `SubscribeLspMessagesUseCase` spawna servidor LSP, encaminha mensagens init/didOpen/completion.
3. Cancelamento da subscription mata o processo LSP.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Filesystem | rootPath |
| Tools | ferramentas LSP (`lsp_*`) |
| Projects | workspace root |

## 6. Arquivos-chave

- `src/server/lilka/lsp/lsp.module.ts`
- `src/server/lilka/lsp/inbound/routers/lsp.router.ts`
- `src/server/lilka/lsp/domain/use-cases/subscribe-lsp-messages.use-case.ts`
- `src/server/lilka/lsp/domain/entities/lsp.entity.ts`
