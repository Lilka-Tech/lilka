# code

## Stack
- **Monaco Editor** — code editor instance (`useMonacoEditor`)
- **xterm.js** (`@xterm/xterm`, `@xterm/addon-fit`, `@xterm/addon-web-links`) — embedded terminal
- **Allotment** — resizable splits
- **vscode-languageserver-protocol** — LSP message types
- Shared lilka stack otherwise

## External Dependencies
- Monaco worker bundles (served by Vite)
- Language servers spawned by the backend (via `lspRouter.subscribe`)
- Local shell processes spawned by the backend (via `terminalRouter.subscribe`)
