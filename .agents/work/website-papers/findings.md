# Walkthrough e Validação — Página de Papers (`website-papers`)

## 1. O que foi implementado

### Backend — Platform API (`src/server/api/papers/`)
- **Persistência (`api_paper`):**
  - Entidade TypeORM [paper.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/domain/entities/paper.entity.ts) compatível com SQLite local (`~/.config/lilkatech/lilka/lilka-api.db`) e PostgreSQL, registrada em [entities.registry.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/database/entities.registry.ts).
  - Migration PostgreSQL [1730000003200-PapersSchema.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/database/migrations/1730000003200-PapersSchema.ts) registrada em [migrations.registry.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/database/migrations.registry.ts).
  - Repositório hexagonal [paper.repository.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/domain/repositories/paper.repository.ts) + [typeorm-paper.repository.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/outbound/adapters/typeorm-paper.repository.ts) e regras de domínio/validação Zod em [paper.commands.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/domain/dtos/paper.commands.ts) e [paper.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/domain/services/paper.service.ts).
- **REST API e proteção de escrita (`/v1/papers`):**
  - [papers.controller.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/inbound/controllers/papers.controller.ts) e guards em [papers.guards.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/inbound/guards/papers.guards.ts):
    - `GET /v1/papers` e `GET /v1/papers/:slug` públicos (ocultam `draft` fora de `DEV`/`test`).
    - `POST /v1/papers`, `PATCH /v1/papers/:slug` e `DELETE /v1/papers/:slug` liberados apenas em `DEV`/`test` (`403` em `STG`/`PRD`).
- **Seed idempotente dos 2 papers iniciais:**
  - [initial-papers.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/outbound/seed/initial-papers.data.ts) + [paper-seed.service.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/outbound/seed/paper-seed.service.ts): semeia automaticamente no boot apenas slugs ausentes (nunca sobrescreve edições existentes):
    1. `harness-como-multiplicador-de-modelos` — tese de transformar processo em regra para modelos econômicos entregarem no nível de modelos de ponta com melhor custo-benefício (mesmo gastando mais tempo/tokens), com bloco estruturado `benchmarks` (`status: 'pending'`) pronto para os resultados futuros.
    2. `processos-e-pessoas-na-era-da-ia` — releitura dos 3 Ps da gestão na era da IA (processo virou gerenciar IA, produto é a ideia que gera afinidade e pessoas — coragem e vontade — tornaram-se o cerne).

### Frontend — Website (`src/client/website/`)
- **Rotas, config e SEO:**
  - Rotas `/papers` e `/papers/:slug` em [App.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/App.tsx).
  - Configuração `VITE_LILKA_API_URL` (fallback `http://127.0.0.1:3001`) em [config.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/config.ts) e [vite.config.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/vite.config.ts).
  - SEO `pt-BR` com `noindex, follow` em [seo.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/seo.ts) (sem alteração em `sitemap.xml`).
  - Links `Papers` na navegação e rodapé da landing ([LandingPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/LandingPage.tsx), [landing.pt.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/copy/landing.pt.ts) e [SiteFooter.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/SiteFooter.tsx)).
- **Interface editorial:**
  - [PapersPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/PapersPage.tsx): feed com filtros por categoria, card em destaque (*featured*) com caixa de tese central, lista de publicações e estados de carregamento/erro da API local com retry.
  - [PaperDetailPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/PaperDetailPage.tsx): leitura longa em Markdown GFM (`react-markdown` + `remark-gfm`), caixa de tese central, sumário lateral sticky (`Sumário`), bloco estruturado [PaperBenchmarksSection.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/PaperBenchmarksSection.tsx) em largura total no desktop e empilhado via `@container` no mobile, e seção `Continuar lendo`.
  - [papers.css](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/papers.css): tokens do tema *Modern Industrial Dark-Glass*, tipografia fluida em `rem`/`clamp()`, respeito a `prefers-reduced-motion`.

## 2. Validações Executadas e Evidências

| Verificação | Resultado |
| --- | --- |
| Unitários + Integração SQLite (`paper.service.test.ts`, `papers-api.integration.test.ts`) | **6 pass, 0 fail** (42 assertions): seed idempotente, GET/POST/PATCH/DELETE, filtros, bloqueio `403` em `PRD` |
| Website DOM + Config + SEO (`bun run test:website`) | **31 pass, 0 fail** (259 assertions across 7 files), incluindo `PapersPage.dom.test.tsx` |
| Build de produção (`bun run build:website`) | **OK** (`dist/website` gerado sem erros) |
| `tsc --noEmit`, `biome check`, `depcruise`, `knip`, `generate:check` | **0 erros** nos arquivos alterados, 0 violações de dependência, 0 achados no Knip, tRPC intacto |
| `check-repo-health.ts` (`react-doctor`, `nestjs-doctor`, `fallow`) | **OK (exit 0)**: React Doctor `100/100`, NestJS Doctor `94/100` (0 erros), 0 novas violações no ratchet |
| E2E real com Playwright + SQLite local (`~/.config/lilkatech/lilka/lilka-api.db`) | **OK**: API `:3001` semeou os 2 papers no banco real; navegação `/ -> /papers -> Paper 1 -> Paper 2` sem erros de console/CORS e sem overflow horizontal em desktop (`1440px`) nem mobile (`390px`) |

### Ajustes visuais identificados na inspeção de screenshots
1. Especificidade de `.papers-section-heading` frente a `.landing h2` (evitou `OUTRAS PUBLICAÇÕES` / `CONTINUAR LENDO` em 42px).
2. Movido `<PaperBenchmarksSection />` para largura total abaixo da grade de leitura, eliminando corte lateral nas 8 colunas em desktop (`benchTableOverflow: false`).
3. Corrigido `caption` da tabela empilhada no mobile (`display: block; inline-size: 100%`) e agrupado data + tempo de leitura sem bullet órfão em quebra de linha.

## 3. Como visualizar localmente e atualizar benchmarks depois

### Subir localmente (somente API + site)
```bash
# Terminal 1 — Platform API com SQLite local (~/.config/lilkatech/lilka/lilka-api.db)
NODE_ENV=DEV PORT=3001 bun run src/server/api/main.ts

# Terminal 2 — Website (http://localhost:5179/papers)
bunx vite --config src/client/website/vite.config.ts
```
Ou subir tudo junto com `bun run start:dev` e abrir `http://localhost:5179/papers`.

### Atualizar os benchmarks do Paper 1 quando a bateria terminar
```bash
curl -X PATCH http://127.0.0.1:3001/v1/papers/harness-como-multiplicador-de-modelos \
  -H 'content-type: application/json' \
  -d '{
    "badge": "Resultados v1 publicados",
    "benchmarks": {
      "status": "complete",
      "headline": "Resultados da bateria v1",
      "methodologyNote": "3 repetições por tarefa em containers isolados (k=3) com controle de prompt caching.",
      "plannedSuites": ["Terminal-Bench 2.0", "SWE-bench Verified", "Sequência Stateful Multi-Tarefa"],
      "metricsTracked": ["pass@1", "pass^k", "Custo USD", "Tokens", "Latência"],
      "updatedAt": "2026-12-22T20:00:00.000Z",
      "entries": [
        {
          "model": "Modelo Econômico",
          "harness": "Single-agent padrão",
          "suite": "Suite combinada",
          "score": "42.0%",
          "costUsd": "$0.04",
          "latency": "48s",
          "tokens": "65k"
        },
        {
          "model": "Modelo Econômico",
          "harness": "Lilka Harness",
          "suite": "Suite combinada",
          "score": "76.0%",
          "costUsd": "$0.18",
          "latency": "195s",
          "tokens": "290k",
          "notes": "Mesmo nível de entrega do frontier por ~5x menos custo."
        }
      ]
    }
  }'
```
