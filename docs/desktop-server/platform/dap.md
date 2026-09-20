# DAP

## 1. Propósito

**Debug Adapter Protocol** — sessões de debug para ferramentas que inspecionam código em runtime. Módulo adapter-only (sem router tRPC); exposto via tools operacionais.

## 2. Entidades principais

Sessões em memória gerenciadas por **`DapSessionManager`** — não persistidas em SQLite.

Contracts:

- **`DapContract`** — interface de sessão
- **`DapFactory`** — spawn de debug adapters

## 3. Procedures tRPC

Nenhuma — consumido indiretamente via Tools module (`dap` tools group).

## 4. Fluxos de execução

1. Agente invoca tool de debug → `DapAdapter` cria sessão via factory.
2. Mensagens DAP encaminhadas ao adapter language-specific.
3. Sessão encerrada ao fim da tool call ou timeout.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Tools | ferramentas debug |
| Filesystem / Projects | paths debuggáveis |

## 6. Arquivos-chave

- `src/server/lilka/dap/dap.module.ts`
- `src/server/lilka/dap/domain/services/dap-session.manager.ts`
- `src/server/lilka/dap/outbound/adapters/dap.adapter.ts`
- `src/server/lilka/dap/inbound/README.md`
