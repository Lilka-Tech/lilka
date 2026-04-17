# LSP

## Stack
- Node.js `child_process.spawn` for launching language server binaries over stdio
- Manual LSP framing: `Content-Length` header + JSON body, buffered across `data` chunks
- `nestjs-trpc` router with tRPC subscriptions for streaming LSP messages to the client
- `OnApplicationShutdown` lifecycle hook to tear down child processes on shutdown
- `node:crypto.randomUUID` for session ids

## Environment Variables
- No module-specific environment variables; `TSS_LOG` is explicitly cleared when spawning `typescript-language-server`

## External Integrations
- **typescript-language-server** (devDependency): external binary spawned as a child process to serve TypeScript/JavaScript LSP features
- Extensible to other LSP-compliant servers by passing a different `languageId`

## Ports Used
- No dedicated network ports; all LSP traffic flows over the spawned process's stdin/stdout and is tunnelled through the app-level tRPC endpoint
