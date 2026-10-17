# Guia de desenvolvimento

Setup, ambientes, testes e convenções para contribuir no Lilka.

Índice rápido do hub de docs: [README.md](README.md).

---

## Pré-requisitos

| Requisito | Obrigatório para |
|-----------|------------------|
| [Bun](https://bun.sh) 1.4+ | Tudo |
| macOS ou Linux | Desktop Electron |
| PostgreSQL 14+ (opcional) | Testes específicos de Cloud API com PostgreSQL |
| Google OAuth app (opcional) | Login cloud local ou remote-api |
| Ollama local (opcional) | Embeddings Knowledge Labs |

---

## Configuração inicial

```bash
bun install

cp src/infrastructure/env/.env.example src/infrastructure/env/.env
cp src/client/lilka/.env.example src/client/lilka/.env
```

### `src/infrastructure/env/.env` — servidores

| Variável | Descrição |
|----------|-----------|
| `PORT` | Desktop server (default `3000`) |
| `DATABASE_URL` | PostgreSQL para Cloud API |
| `API_JWT_SECRET` | Mín. 32 chars — obrigatório com Cloud API |
| `GOOGLE_CLIENT_ID` | OAuth — login e sync |
| `LILKA_DATABASE_PATH` | Override do SQLite (default `~/.lilka/lilka.db`) |
| `STRIPE_*` | Billing local — placeholders OK para dev sem pagamentos |

Cloud API na porta `3001` é definida inline no script `start:dev` (`PORT=3001`), não no `.env`.

### `src/client/lilka/.env` — cliente Vite (modo dev)

```env
VITE_TRPC_URL=/trpc
VITE_API_URL=/api/trpc
VITE_GOOGLE_CLIENT_ID=   # mesmo Client ID do server, se testar login
```

### `src/client/lilka/.env.production` — perfil remote-api / prd

Carregado automaticamente com `--mode production`:

```env
VITE_TRPC_URL=http://127.0.0.1:3000/trpc
VITE_API_URL=https://api.lilka.tech/trpc
```

Usado por `start:remote-api` e `start:prd` — **não** sobrescreve o `.env` de dev.

---

## Ambientes de execução (detalhado)

### Comparação

```
start:dev
├── supervise-lilka-server → desktop :3000 (watch)
├── cloud API              → :3001 (watch)
├── wait-for-dev-server    → exige :3000 + :3001
└── vite (dev) + electron  → :5173

start:remote-api
├── supervise-lilka-server → desktop :3000 (watch)
├── wait-for-dev-server    → exige só :3000 (LILKA_DEV_WAIT_FOR_API=false)
└── vite (--mode production) + electron → cloud via api.lilka.tech

start:prd
├── supervise-lilka-server → desktop :3000 (sem watch)
├── wait-for-dev-server    → exige só :3000
└── vite (--mode production) + electron
```

### Aplicativo instalado e dados de desenvolvimento

O aplicativo instalado usa `~/.lilka` para banco, perfis do navegador, chaves, gravações e demais dados locais. Ele inicia seu próprio backend em uma porta livre e não reutiliza o servidor de desenvolvimento.

`bun run start:dev` usa `~/.lilka-dev`, incluindo os dois bancos SQLite e o perfil Electron. `start:remote-api`, `start:prd`, `dev:electron` e `db:bootstrap` também isolam seus dados locais nessa raiz. Os nomes `remote-api` e `prd` selecionam a API remota; não selecionam os dados do aplicativo instalado. Testes que chamam a API remota ainda usam a conta remota autenticada.

Para outra instância de desenvolvimento: `LILKA_DEV_DATA_DIR=/caminho/absoluto bun run start:dev`. O launcher rejeita a raiz de uso diário, seus ancestrais, descendentes e links simbólicos para ela. Todos os comandos de desenvolvimento passam pelo launcher de isolamento.

O ícone original fica em `src/assets/packaging/icon-source.png`. Em macOS, `bun run build:icons` gera os assets PNG, ICNS e ICO usados no empacotamento. `bun run build:electron` gera o aplicativo. O bundle resolve caminhos a partir do runtime instalado e rejeita referências absolutas ao checkout de build. Após empacotar, `bun run test:daily-development-isolation` valida duas instâncias simultâneas, persistência separada e conexão do renderer.

### `start:dev`

```bash
bun run start:dev
```

**Quando:** desenvolvimento diário de qualquer camada — backend desktop, cloud API, UI.

**Persistência:** o launcher usa `~/.lilka-dev/lilka.db` e `~/.lilka-dev/lilka-api.db` (SQLite local). Ele sobrescreve os caminhos de banco e `DATABASE_URL` herdados do shell ou `.env` para impedir acesso acidental aos bancos de uso diário. Não exige PostgreSQL para iniciar a API local.

**Bootstrap SQLite** (se DB local corrompido ou primeira run):

```bash
bun run db:bootstrap
```

### `start:remote-api`

```bash
bun run start:remote-api
```

**Quando:**

- Trabalhar em features que consomem cloud (login, marketplace, sync, billing) **sem** subir PostgreSQL
- Validar integração contra API deployada
- Desenvolver UI desktop enquanto backend cloud é mantido por outro time/ambiente

**O que funciona localmente:** chat, agents, tools, projetos, knowledge — tudo no desktop server.

**O que vai para remoto:** auth, user preferences cloud, marketplace browse/publish, project sync remoto.

**Não esqueça:** `GOOGLE_CLIENT_ID` no `.env` do server se for testar login (token validation).

### `start:prd`

```bash
bun run start:prd
```

**Quando:** smoke test com cliente pré-compilado (sem HMR), server sem reload — closer to release desktop.

### Website isolado

```bash
bun run start:website
```

Landing em Vite separado — sem backends Lilka.

---

## Estrutura do repositório

```
src/
├── client/
│   ├── lilka/          # App desktop (React + Electron)
│   └── website/        # Landing page
├── server/
│   ├── lilka/          # Desktop server (~45 módulos)
│   ├── api/            # Platform API (auth, marketplace, sync)
│   ├── shared/         # Shared kernel (sem deps de domínio)
│   └── runner/         # Agent Runtime worker (execução cloud — deploy separado)
└── infrastructure/
    ├── env/            # Templates .env
    ├── repo/           # biome, knip, dependency-cruiser, playwright
    └── tooling/        # Build scripts, health check

test/
├── unit/               # Testes Bun
├── integration/
├── e2e/lilka/          # Playwright (chat, agency, code)
└── scripts/            # wait-for-dev-server, supervise, bounded runner
```

---

## Projeto `.agents` vs instalação `~/.lilka`

Dois prefixos diferentes aparecem na documentação e no código:

| Caminho | Escopo |
|---------|--------|
| `<raiz-do-projeto>/.agents/` | Harness portátil **do projeto** — arquivos versionáveis (Git), sincronizados quando **Sincronizar `.agents`** está ligado. Constante `HARNESS_DIRECTORY_NAME`. |
| `~/.lilka/` | Dados da **instalação** Lilka no usuário — SQLite (`lilka.db` por padrão), caches, plugins, runtime derivado de memória, etc. Não commitar no repositório do app. |

O diretório legado `<projeto>/.lilka/` (harness v4) não é a raiz portátil na v0. Detalhes de sync e procedures: [desktop-server/workspace/harness.md](desktop-server/workspace/harness.md) · SDD [sdd/dotagents-project-portability.md](sdd/dotagents-project-portability.md).

---

## Comandos de validação

| Comando | O que faz |
|---------|-----------|
| `bun run check` | Policy + typecheck + lint + knip + depcruise + repo health |
| `bun run typecheck` | `tsc --noEmit` |
| `bun run lint` / `lint:fix` | Biome |
| `bun test` | Suite completa (unit + integration + e2e selecionados) |
| `bun run test:e2e` | Playwright — sobe servidores E2E dedicados |
| `bun run test:mutation` | Stryker (pesado) |
| `bun run generate` | Regenera client tRPC |
| `bun run generate:check` | Falha se trpc/ desatualizado |
| `bun run build:electron` | Build instalável |
| `bun run dev:diagnose` | Diagnóstico memória/portas dev |

### Playwright E2E

`bun run test:e2e` usa **portas separadas** do dev normal:

| Projeto | Porta Vite | Escopo |
|---------|------------|--------|
| chat | `5174` | Streaming, tools, attachments |
| agency | `5175` | Workflows multi-agente |
| code | `5176` | Editor, git, filesystem |

Cada projeto sobe seu próprio NestJS + Vite via `test/e2e/lilka/*/server.ts`. Não conflita com `start:dev` em `5173` se rodados separadamente (`reuseExistingServer` fora de CI).

---

## Workflow tRPC

1. Use-case em `domain/use-cases/`
2. Router em `inbound/routers/` com `@Query` / `@Mutation`
3. `bun run generate`
4. Consumir no client como `trpc.{router}Router.{procedure}` (ex.: `trpc.taskRouter.createTask`)

Dois entrypoints de geração:

- `src/server/lilka/app.module.ts` → `trpc/server.ts`
- `src/server/api/app.module.ts` → `trpc/api.ts`

---

## Novo módulo de domínio

1. Pasta hexagonal em `src/server/lilka/<nome>/`
2. Registrar em `app.module.ts` (`DomainModules`)
3. Respeitar `src/infrastructure/repo/dependency-cruiser.cjs`
4. Documentar em `docs/desktop-server/<contexto>/<nome>.md`

---

## Variáveis úteis (runtime)

| Variável | Efeito |
|----------|--------|
| `LILKA_COMPACT_LOGS=true` | Logs reduzidos (já setado nos scripts start) |
| `LILKA_LOG_LEVEL` | Nível pino (debug, info, …) |
| `LILKA_KNOWLEDGE_V2=false` | Desliga injeção automática Knowledge |
| `LILKA_EMBEDDING_BASE_URL` | Ollama para embeddings |
| `LILKA_DEV_WAIT_FOR_API=false` | Não espera :3001 (remote-api/prd) |
| `LILKA_DEV_SERVER_PORT` | Override porta probe (default 3000) |
| `LILKA_DEV_API_PORT` | Override porta API probe (default 3001) |

---

## Contribuição

- [CONTRIBUTING.md](../src/infrastructure/repo/rules/CONTRIBUTING.md)
- [CLA](../src/infrastructure/repo/rules/CLA.md)
- [Code of Conduct](../src/infrastructure/repo/rules/CODE_OF_CONDUCT.md)

Documentação funcional: [README.md](README.md) · Arquitetura: [ARCHITECTURE.md](ARCHITECTURE.md)
