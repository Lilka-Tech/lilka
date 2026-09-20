# Terminal

## 1. Propósito

Gerencia **sessões de terminal PTY** locais — criação, I/O, resize e destruição. Subscriptions entregam output em tempo real ao cliente.

## 2. Entidades principais

**`TerminalSessionEntity`** (`terminal/domain/entities/terminal-session.entity.ts`):

- `sessionId`, `cwd`, `cols`, `rows`
- Estado do processo filho (PID metadata)

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `listSessions` | Query | Sessões ativas |
| `createSession` | Mutation | Cria PTY (cwd, shell, env) |
| `write` | Mutation | Envia input ao terminal |
| `resize` | Mutation | Ajusta cols/rows |
| `destroySession` | Mutation | Encerra sessão |
| `subscribeTerminal` | Subscription | Stream de output |

## 4. Fluxos de execução

1. Cliente abre terminal integrado → `createSession` com cwd do workspace.
2. Input do usuário via `write`; output via subscription.
3. Tools `bash`/`run_terminal_cmd` podem usar sessões gerenciadas ou spawn efêmero.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Tools | execução de comandos |
| Projects | cwd escopado |
| Worktrees | cwd por worktree selecionado |

## 6. Arquivos-chave

- `src/server/lilka/terminal/terminal.module.ts`
- `src/server/lilka/terminal/inbound/routers/terminal.router.ts`
- `src/server/lilka/terminal/domain/entities/terminal-session.entity.ts`
