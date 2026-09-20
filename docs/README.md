# Documentação Lilka

Hub de documentação do repositório: como rodar ambientes locais, validar mudanças e entender cada módulo do sistema.

| Guia | Para quê |
|------|----------|
| **Este README** | Visão geral, ambientes de execução e índice de módulos |
| [DEVELOPMENT.md](DEVELOPMENT.md) | Setup detalhado, variáveis de ambiente, contribuição |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Modelo arquitetural e bounded contexts |
| [architecture/](architecture/) | Diagramas e regras hexagonais |

---

## Comece aqui

```bash
git clone https://github.com/Lilka-Tech/lilka.git
cd lilka
bun install

# 1. Configurar ambiente (obrigatório na primeira vez)
cp src/infrastructure/env/.env.example src/infrastructure/env/.env
cp src/client/lilka/.env.example src/client/lilka/.env

# 2. Subir stack completa (recomendado para desenvolvimento diário)
bun run start:dev
```

**Pré-requisitos:** [Bun](https://bun.sh) 1.4+, macOS ou Linux. Para `start:dev`, PostgreSQL local na URL de `DATABASE_URL` (Cloud API).

---

## Ambientes de execução

O Lilka tem **dois backends** independentes. O cliente Electron fala com ambos via tRPC:

| Backend | Porta padrão | Banco | Responsabilidade |
|---------|--------------|-------|------------------|
| **Desktop server** | `3000` | SQLite (`~/.lilka/lilka.db`) | Chat, agents, tools, projetos, execução local |
| **Platform API** | `3001` | PostgreSQL | Auth, marketplace, billing, sync de projetos |
| **Agent Runtime (Runner)** | `3002` | PostgreSQL (shared) | Execução cloud de agents/agencies — **em dev, deploy separado** |

O Vite (porta `5173`) faz proxy:

- `/trpc` → desktop server (`3000`)
- `/api/trpc` → cloud API (`3001`) — apenas quando ela está rodando

### Qual comando usar?

| Comando | Desktop server | Cloud API local | Cliente | Quando usar |
|---------|----------------|-----------------|---------|-------------|
| **`bun run start:dev`** | `:3000` (watch) | `:3001` (watch) | Vite dev + Electron | **Desenvolvimento padrão** — HMR, marketplace e auth locais |
| **`bun run start:remote-api`** | `:3000` (watch) | **não sobe** | Vite **production** + Electron | Testar contra **API cloud remota** (`api.lilka.tech`) sem PostgreSQL |
| **`bun run start:prd`** | `:3000` (sem watch) | **não sobe** | Vite **production** + Electron | Smoke local com build de cliente parecido com release |
| **`bun run start:website`** | — | — | Website Vite | Apenas landing page |

### `start:dev` — stack completa local

Sobe **quatro processos** em paralelo:

1. Desktop server — `src/server/lilka/main.ts`
2. Cloud API — `src/server/api/main.ts` (`PORT=3001`)
3. Vite dev server — `http://localhost:5173`
4. Electron — aguarda servidores prontos via `wait-for-dev-server`

**Requer:** PostgreSQL acessível em `DATABASE_URL` (ver `.env.example`). Secrets mínimos: `API_JWT_SECRET`, `GOOGLE_CLIENT_ID` se for testar login.

**Variáveis do client** (`src/client/lilka/.env`):

```env
VITE_TRPC_URL=/trpc          # proxy → localhost:3000
VITE_API_URL=/api/trpc       # proxy → localhost:3001
```

### `start:remote-api` — desktop local + cloud remota

Propósito: desenvolver o **desktop server e UI** usando a **Cloud API de produção/staging**, sem rodar PostgreSQL, Stripe ou migrations localmente.

- **Não** inicia o processo na porta `3001`
- Vite roda com `--mode production`, carregando `src/client/lilka/.env.production`:

```env
VITE_TRPC_URL=http://127.0.0.1:3000/trpc
VITE_API_URL=https://api.lilka.tech/trpc
```

- `LILKA_DEV_WAIT_FOR_API=false` — não bloqueia esperando API local

**Ideal para:** login Google real, marketplace remoto, sync de projetos cloud, billing — sem infra cloud local.

**Limitação:** funcionalidades cloud dependem de rede e do ambiente remoto; mudanças na Cloud API exigem deploy lá, não refletem automaticamente no seu checkout.

Para apontar para outra URL cloud, sobrescreva `VITE_API_URL` antes de subir ou edite `.env.production` localmente (não commite credenciais).

### `start:prd` — perfil release-like

Igual ao `start:remote-api` em termos de **cloud remota** e Vite production, mas:

- Desktop server **sem** `--watch` (processo único, mais estável para smoke)
- Útil para validar comportamento próximo ao build instalável

---

## Mapa de portas (referência rápida)

| Porta | Serviço | Comando típico |
|-------|---------|----------------|
| `3000` | Desktop server tRPC | todos os `start:*` exceto website |
| `3001` | Platform API (tRPC + REST marketplace) | apenas `start:dev` |
| `3002` | Agent Runtime (Runner) | deploy separado — não sobe em `start:dev` |
| `5173` | Vite dev (Electron UI) | `start:dev`, `start:remote-api`, `start:prd` |
| `5174–5176` | Vite E2E isolados | `bun run test:e2e` (chat, agency, code) |
| `5432` | PostgreSQL | necessário para Cloud API local |

Diagnóstico de memória/portas: `bun run dev:diagnose`

---

## Testes e validação

### Antes de abrir PR

```bash
bun run check          # typecheck + lint + knip + dependency-cruiser + health
bun test               # unit + integration (+ e2e marketplace selecionados)
```

### Suites específicas

| Comando | Escopo |
|---------|--------|
| `bun run test:e2e` | Playwright — chat, agency, code (sobe servidores próprios em `5174–5176`) |
| `bun run test:e2e:acp-ui` | Playwright ACP UI |
| `bun run test:desktop-runtime` | Smoke do runtime desktop empacotado |
| `bun run test:website` | Landing page |
| `bun run generate:check` | Verifica se tipos tRPC gerados estão atualizados |

### Banco de dados

| Comando | Quando |
|---------|--------|
| `bun run db:bootstrap` | Primeira execução / reset SQLite local |
| `bun run db:migrate` | Aplicar migrations PostgreSQL (Cloud API) |
| `bun run generate` | Após alterar routers tRPC — regenera `src/client/lilka/trpc/` |

### Fluxo sugerido por tipo de mudança

| Você alterou… | Rode |
|---------------|------|
| Backend desktop (`src/server/lilka/`) | `bun run check` + `bun test` + `start:dev` manual |
| Cloud API (`src/server/api/`) | `db:migrate` + `start:dev` + testes marketplace |
| Client (`src/client/lilka/`) | `bun run check` + `test:e2e` relevante |
| Integração cloud (auth, sync, billing) | `start:remote-api` + fluxo manual no Electron |
| tRPC routers | `bun run generate` + `generate:check` |

Detalhes adicionais: [DEVELOPMENT.md](DEVELOPMENT.md).

---

## O que é o Lilka

Ambiente desktop para trabalho agentic:

- **Chat com agentes** — tools, skills, providers, memória
- **Agencies** — workflows multi-agente com execução em tempo real
- **Projetos reais** — código, terminal, Git, LSP no escopo do projeto
- **Marketplace** — agencies, skills e appearance (via Platform API)

### Arquitetura resumida

```
Cliente Electron + React
    │ tRPC /trpc              │ tRPC Platform API ( /api/trpc ou remota )
    ▼                         ▼
Desktop Server (:3000)    Platform API (:3001)
SQLite + sqlite-vec       PostgreSQL + Stripe

Agent Runtime (Runner :3002) — execução cloud, deploy separado, em desenvolvimento
```

Diagramas e bounded contexts: [architecture/overview.md](architecture/overview.md) · [bounded-contexts.md](architecture/bounded-contexts.md)

**Portabilidade do projeto:** configuração compartilhável em `<workspace>/.agents/` (sync via Harness); dados da instalação em `~/.lilka/` — ver [harness](desktop-server/workspace/harness.md) e [SDD `.agents`](sdd/dotagents-project-portability.md).

---

## Índice de módulos

Documentação funcional de cada bounded context. Cada página descreve propósito, entidades, procedures tRPC, fluxos e integrações.

### Arquitetura

- [Visão geral](architecture/overview.md)
- [Bounded contexts](architecture/bounded-contexts.md)
- [Padrão hexagonal](architecture/hexagonal-pattern.md)

### Desktop server

Índice: [desktop-server/README.md](desktop-server/README.md)

| Contexto | Módulos |
|----------|---------|
| **Orquestração** | [agents](desktop-server/agent-orchestration/agents.md) · [agencies](desktop-server/agent-orchestration/agencies.md) · [workflow model](desktop-server/agent-orchestration/workflow-model.md) · [steps](desktop-server/agent-orchestration/steps.md) · [tasks](desktop-server/agent-orchestration/tasks.md) · [messages](desktop-server/agent-orchestration/messages.md) · [commands](desktop-server/agent-orchestration/commands.md) · [triggers](desktop-server/agent-orchestration/triggers.md) · [+ outros](desktop-server/agent-orchestration/) |
| **Workspace** | [projects](desktop-server/workspace/projects.md) · [conversations](desktop-server/workspace/conversations.md) · [harness](desktop-server/workspace/harness.md) · [terminal](desktop-server/workspace/terminal.md) · [+ outros](desktop-server/workspace/) |
| **Conhecimento** | [knowledge-labs](desktop-server/knowledge/knowledge-labs.md) · [memories](desktop-server/knowledge/memories.md) |
| **Capacidades** | [tools](desktop-server/capabilities/tools.md) · [skills](desktop-server/capabilities/skills.md) · [video-editing](desktop-server/capabilities/video-editing.md) · [permissions](desktop-server/capabilities/tool-call-permissions.md) |
| **Integrações** | [mcps](desktop-server/integrations/mcps.md) · [providers](desktop-server/integrations/providers.md) · [acps](desktop-server/integrations/acps.md) · [+ outros](desktop-server/integrations/) |
| **Plataforma** | [database](desktop-server/platform/database.md) · [bootstrap](desktop-server/platform/bootstrap.md) · [+ outros](desktop-server/platform/) |

### Cloud API

Índice: [cloud-api/README.md](cloud-api/README.md)

| Superfície | Documentação | Status |
|------------|--------------|--------|
| **Platform API** (comum) | [cloud-api/platform/](cloud-api/platform/) | Operacional |
| **Agent Runtime** (execução) | [cloud-api/runtime/](cloud-api/runtime/) | Em desenvolvimento |

### Cliente

Índice: [client/README.md](client/README.md) — console, chat, workshop, task workflow, inbox, settings, electron.

---

## Convenções da documentação

Cada módulo segue: **Propósito → Entidades → tRPC → Fluxos → Integrações → Arquivos-chave**.

Cross-module usa **contracts + adapters** (enforced por `dependency-cruiser`). ADRs existentes: [TOOLS.md](../src/server/lilka/tools/TOOLS.md), [KNOWLEDGE-LABS.md](../src/server/lilka/knowledge-labs/KNOWLEDGE-LABS.md).
