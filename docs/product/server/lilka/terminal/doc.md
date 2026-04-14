# terminal

## Purpose
Expor terminal interativo (PTY) ao cliente via WebSocket para modo Code.

## Responsibilities
- Criar/destruir sessões PTY
- Fazer streaming bidirecional de IO
- Gerenciar resize e eventos de sessão

## Domain Rules
- Cada sessão é isolada por usuário
- Shell padrão definido por env do usuário

## User Stories
TBD: user stories ainda não formalizadas para este módulo.
