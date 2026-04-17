# LSP

## Dependencies
- None (self-contained module; depends only on Node.js `child_process`, `crypto`, and `url` primitives)

## Dependents
- Consumed by the Code-mode feature on the client via tRPC (no server-side module depends on it)

## Contracts Exposed
- `LanguageServerContract` (domain port): abstract class declaring `start`, `send`, `subscribe`, `destroy`, and `list` — the full surface any language-server implementation must satisfy
- `LspRouter` (inbound adapter): tRPC router exposing `listSessions` (query), `startSession`/`send`/`destroySession` (mutations), and `subscribe` (subscription); injects the five use-cases

## Contracts Consumed
- No external module contracts consumed

## Architecture
The module follows the hexagonal layout used across Lilka:
- **Domain use-cases** (one public `execute` each): `StartLspSessionUseCase`, `SendLspMessageUseCase`, `SubscribeLspMessagesUseCase`, `DestroyLspSessionUseCase`, `ListLspSessionsUseCase`. Each delegates to `LanguageServerContract`, keeping the router free of transport or process concerns.
- **Outbound adapter**: `LanguageServerAdapter` extends `LanguageServerContract` and owns the in-memory session registry, `spawn`ing `typescript-language-server --stdio`, LSP framing (`Content-Length` header parsing), and the JSON-RPC `initialize`/`shutdown`/`exit` handshake. It implements `OnApplicationShutdown` to tear down every spawned child on Nest lifecycle exit, and uses an `EventEmitter`-like push-to-pull bridge (a per-session listener list plus a queue of pending `waiters`) to feed the `subscribe` `AsyncGenerator` without dropping messages.
- **Inbound adapter**: `LspRouter` converts tRPC inputs into use-case calls and yields from the subscription generator.

## Dependency Diagram
```mermaid
graph LR
  LspRouter --> UseCases[Use-Cases]
  UseCases --> LanguageServerContract
  LanguageServerAdapter -.implements.-> LanguageServerContract
  LanguageServerAdapter -->|spawn/stdio| TypescriptLanguageServer[(typescript-language-server)]
  Client -->|tRPC| LspRouter
```
