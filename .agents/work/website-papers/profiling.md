# Profiling — Página de Papers no Site do Lilka (`website-papers`)

> Levantamento técnico do website (`src/client/website/`), Platform API (`src/server/api/`), banco de dados local/PostgreSQL, design system e gates de qualidade para embasar a criação da página `/papers` e dos dois papers iniciais.

## 1. Alinhamento com o Usuário

Decisões confirmadas antes do plano:
- **Idioma:** Português (PT-BR), acompanhando a landing principal (`/` e `/lilka`) e as teses fornecidas.
- **Visibilidade na fase local:** Link `Papers` incluído na navegação e no rodapé da landing para fácil acesso local, mantendo `noindex` nos metadados SEO e fora do `sitemap.xml` até a publicação oficial.
- **Modelo de operação:** UI editorial somente leitura alimentada pelo banco da Platform API (`src/server/api`), com seed idempotente dos 2 papers iniciais e endpoints REST locais (`POST`, `PATCH`, `DELETE`) bloqueados fora de `DEV`/`TEST` para facilitar a atualização futura dos benchmarks.

## 2. Arquitetura Verificada no Repositório

### 2.1 Website (`src/client/website/`)
- **Stack:** Vite 8 + React 19 + `react-router-dom` 7 (`BrowserRouter` em `src/client/website/main.tsx`), sem TanStack Query nem cliente tRPC.
- **Dependências de Markdown já instaladas no root `package.json`:** `react-markdown@^10.1.0` e `remark-gfm@^4.0.1` (permitem renderizar artigos completos com tabelas GFM, blockquotes e código de forma segura, sem `dangerouslySetInnerHTML` e sem novas dependências).
- **Roteamento (`src/client/website/App.tsx`):** Match manual sobre `pathname` normalizado (`/` / `/lilka`, `/company`, `/security`, `/privacy`, `/retention`, `/terms`, `/contribute`, `/cla`, `/contributors`).
- **Configuração (`src/client/website/config.ts` e `vite.config.ts`):** Valida variáveis `VITE_*` com Zod; servidor local roda na porta `5179` (`LILKA_WEBSITE_PORT ?? 5179`). Hoje não expõe `VITE_LILKA_API_URL`, que será adicionada com fallback local `http://127.0.0.1:3001`.
- **Design System (`src/client/website/lilka-landing.css` e `globals.css`):**
  - Identidade visual da landing principal: *Modern Industrial Dark-Glass* (`#0b0d10` obsidian, grid hairline técnico, superfícies em gradiente `#151921 -> #0f1218`, tipografia `Inter` + `DM Mono`, ink primário `#f5f7fa`, secundário `#a4acb9`, muted `#788190`).
  - Componentes reutilizáveis: `WebsiteBackground`, `LilkaWordmark`, `LilkaMark`, `useReducedMotion`.
- **Restrições verificadas nos testes existentes (`test/unit/client/website/`):**
  - `LandingPage.dom.test.tsx`: proíbe `—` (em-dash), `–` (en-dash), `'Agências'` e `'Katec'` no texto da landing; exige contagem exata de elementos de mídia e preserva ordem de seções em `landingSectionOrder`.
  - `config.test.ts`: faz `toEqual` estrito sobre o objeto retornado por `getWebsiteConfig()` — precisa ser atualizado junto com `lilkaApiUrl`.
  - `seo.test.ts`: valida `normalizeWebsitePath`, `getPageSeo`, `applyPageSeo` (título, `lang`, `canonical`, `robots`, `og:*`, JSON-LD).

### 2.2 Platform API (`src/server/api/`)
- **Stack:** NestJS 11 + Fastify 5 + TypeORM 0.3 + Zod 4 + `nestjs-trpc` + `nestjs-pino`.
- **Porta local:** `3001` (`PORT=3001` em `src/infrastructure/tooling/development-commands.json`).
- **CORS:** Já configurado em `CreateNestAppHelper.configureCors()` (`origin: true`, métodos `GET,HEAD,PUT,PATCH,POST,DELETE`), permitindo chamadas diretas do site em `http://localhost:5179` para `http://127.0.0.1:3001`.
- **Banco de dados (`src/server/api/shared/api-database.config.ts` e `src/server/api/database/data-source.ts`):**
  - Em `DEV`/`TEST` (sem `DATABASE_URL` Postgres): usa **SQLite** em `~/.config/lilkatech/lilka/lilka-api.db` (ou `DATABASE_PATH`) com `enableWAL: true`, `autoLoadEntities: true` e `synchronize: !isProduction`.
  - Em `STG`/`PRD` (com `DATABASE_URL=postgres://...`): usa **PostgreSQL** com `synchronize: false`, `API_ENTITIES` (`src/server/api/database/entities.registry.ts`) e `API_MIGRATIONS` (`src/server/api/database/migrations.registry.ts`).
  - Última migration existente: `1730000003100-OrganizationBilling.ts`. Próxima migration: `1730000003200-PapersSchema.ts`.
  - Padrão de colunas compatível com SQLite e Postgres no repo (`BillingPlanEntity`, `ProjectEntity`, `DesktopSignInEntity`): `@PrimaryGeneratedColumn('uuid')`, `@Column({ type: 'varchar', length: ... })`, `@Column({ type: 'text' })`, `@Column({ type: 'simple-json' })` (mapeia para `text` na migration Postgres), `@CreateDateColumn()` / `@UpdateDateColumn()` (`TIMESTAMPTZ` na migration Postgres).
- **REST vs tRPC:** Controllers REST públicos coexistem normalmente na API (`ApiHealthController`, `DesktopSignInController`, `StripeWebhookController`) com tratamento uniforme de erros via `PublicApiExceptionFilter`. Usar REST (`/v1/papers`) evita acoplar o site estático ao bundle tRPC/React Query e mantém `src/client/lilka/trpc/api.ts` intacto (`bun run generate:check` limpo).

### 2.3 Contexto de Domínio para os Papers
- **Paper 1 (Harness como multiplicador de modelos):** O projeto já possui trabalho ativo de desenho experimental em `.agents/work/harness-benchmark/profile.md` (suites: Terminal-Bench 2.0, SWE-bench Verified, Sequência Stateful Multi-Tarefa e Engenharia Multi-Restrição; variantes `Lilka-Base`, `Lilka-Meta`, `Lilka-Line` vs harnesses de mercado; métricas `pass@1`, `pass^k`, USD efetivo com prompt caching, tokens e wall-clock time). O Paper 1 refletirá fielmente a tese do usuário (transformar processo em regra para fazer modelos mais fracos/econômicos entregarem no nível de frontier com melhor custo-benefício, mesmo sem vencer em latência ou volume bruto de tokens) e trará um bloco estruturado `benchmarks` pronto para receber os resultados reais depois.
- **Paper 2 (Processos e pessoas):** Releitura dos 3 Ps da gestão (Pessoas, Processos, Produto) na era da IA: processo virou gerenciar IA e deixou de ser gargalo raro; produto é a ideia que gera afinidade para vir trabalhar; pessoas — especialmente coragem e vontade — tornaram-se o multiplicador central.

## 3. Gates de Qualidade e Restrições Arquiteturais

Qualquer implementação neste repositório precisa passar sem regressões em:
1. **`dependency-cruiser` (`src/infrastructure/repo/configs/dependency-cruiser.cjs`):**
   - `domain/` nunca importa de `inbound/` ou `outbound/`.
   - Logo, o `PaperSeedService` (que importa os dados iniciais) deve ficar em `outbound/seed/` (seguindo `ProvidersSeed` em `src/server/lilka/providers/outbound/seed/provider.seed.ts`), nunca dentro de `domain/`.
   - Zero ciclos em runtime.
2. **`biome` (`src/infrastructure/repo/configs/biome.json`):**
   - Aspas simples, ponto e vírgula, `lineWidth: 160`, regras `a11y` ativas e atenção a `noDescendingSpecificity` no CSS.
3. **`knip` (`src/infrastructure/repo/configs/knip.json`):**
   - Nenhum arquivo/export órfão desconectado dos entrypoints.
4. **`check-repo-health.ts` (`react-doctor`, `nestjs-doctor`, `fallow`):**
   - Componentes React e serviços NestJS enxutos, baixa complexidade ciclomática, sem ciclos de módulo.
5. **Padrões Web Modernos (`modern-web-guidance`):**
   - Tipografia em `rem` com `clamp()`, `line-height` sem unidade, medida de leitura entre `60ch–68ch`, `text-wrap: balance` em títulos e `text-wrap: pretty` em parágrafos.
   - Tabelas responsivas com wrapper focável (`tabindex="0"`, `role="region"`), headers sticky e layout empilhado via `@container` em larguras estreitas.
   - CSS Grid + Subgrid nos cards para alinhamento consistente e respeito total a `prefers-reduced-motion`.
