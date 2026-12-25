# Plano de Execução — Página de Papers no Site do Lilka (`website-papers`)

## 1. Objetivo

Criar uma seção editorial de **Papers** (`/papers` e `/papers/:slug`) no site do Lilka (`src/client/website`), inspirada nos blogs de pesquisa da Anthropic e da OpenAI e integrada ao visual *Modern Industrial Dark-Glass* da landing principal.

Os papers serão persistidos no banco de dados da Platform API (`src/server/api`, SQLite em desenvolvimento local e migration pronta para PostgreSQL), pré-populados por um seed idempotente com os dois papers iniciais em PT-BR e preparados para atualização futura (como a inclusão dos resultados de benchmark do Paper 1 via `PATCH /v1/papers/:slug`).

```mermaid
flowchart LR
  subgraph Website["src/client/website (:5179)"]
    Landing["LandingPage (/)"] -->|link Papers| List["PapersPage (/papers)"]
    List -->|"/papers/:slug"| Detail["PaperDetailPage"]
    Detail --> MD["Markdown + TOC"]
    Detail --> Bench["PaperBenchmarksSection"]
  end

  subgraph Api["src/server/api (:3001)"]
    Ctrl["PapersController (/v1/papers)"] --> Svc["PaperService"]
    Seed["PaperSeedService (OnApplicationBootstrap)"] --> Repo
    Svc --> Repo["TypeOrmPaperRepository"]
    Repo --> DB[("api_paper (SQLite local / Postgres)")]
  end

  List -->|"GET /v1/papers"| Ctrl
  Detail -->|"GET /v1/papers/:slug"| Ctrl
  Script["Script / curl local (DEV)"] -.->|"POST / PATCH / DELETE"| Ctrl
```

## 2. Decisões de Escopo e Revisão do Usuário

> [!IMPORTANT]
> **Alinhamento já confirmado:**
> - **Idioma:** PT-BR na interface de `/papers` e nos dois papers iniciais.
> - **Navegação local:** Link `Papers` adicionado ao header e rodapé da landing, com `<meta name="robots" content="noindex, follow">` e sem inclusão no `sitemap.xml` enquanto estiver em fase local.
> - **Escrita segura:** Leitura pública (`GET /v1/papers` e `GET /v1/papers/:slug`). Escrita (`POST`, `PATCH`, `DELETE`) permitida **exclusivamente** quando `isApiLocalOrTestEnv()` for verdadeiro (bloqueada com `403` em `STG`/`PRD`).

> [!NOTE]
> **Sem alteração de contrato tRPC:** O módulo `papers` expõe apenas endpoints REST sob `/v1/papers`. Isso evita puxar `@trpc/client` para o website estático e mantém `src/client/lilka/trpc/api.ts` inalterado.

## 3. Fases de Implementação

### Fase 1 — Backend e Persistência na Platform API (`src/server/api/papers/`)

Objetivo: Modelar a tabela `api_paper`, registrar entidade e migration, implementar o repositório hexagonal, serviço de domínio, controller REST e seed idempotente dos 2 papers iniciais.

#### Arquivos a criar
- **[NEW] `src/server/api/papers/domain/entities/paper.entity.ts`**
  - `@Entity('api_paper')` compatível com SQLite e PostgreSQL:
    - `id` (`uuid`, PK)
    - `slug` (`varchar(140)`, único)
    - `title` (`varchar(200)`)
    - `subtitle` (`text`)
    - `summary` (`text` — tese/resumo exibido no card e no destaque de topo)
    - `category` (`varchar(64)` — ex.: `'Pesquisa'`, `'Perspectiva'`)
    - `badge` (`varchar(80)`, nullable — ex.: `'Working Paper · Benchmarks em andamento'`, `'Ensaio'`)
    - `tags` (`simple-json`, `string[]`)
    - `authors` (`simple-json`, `string[]`)
    - `status` (`varchar(24)`, default `'published'` — `'draft' | 'published'`)
    - `bodyMarkdown` (`text`)
    - `benchmarks` (`simple-json`, nullable — estrutura `PaperBenchmarksBlock | null`)
    - `readingTimeMinutes` (`integer`)
    - `featured` (`boolean`, default `false`)
    - `publishedAt` (`Date | null`, nullable)
    - `createdAt`, `updatedAt`
- **[NEW] `src/server/api/papers/domain/dtos/paper.commands.ts`**
  - Schemas Zod para `PaperBenchmarkEntrySchema`, `PaperBenchmarksBlockSchema`, `CreatePaperInputSchema`, `UpdatePaperInputSchema`, `ListPapersQuerySchema` e regex de `slug` (`/^[a-z0-9]+(?:-[a-z0-9]+)*$/`).
  - Helper puro `estimateReadingTimeMinutes(markdown: string)` (~200 palavras/min, mínimo 1).
- **[NEW] `src/server/api/papers/domain/repositories/paper.repository.ts`**
  - Classe abstrata `PaperRepository` (`list`, `findBySlug`, `create`, `save`, `deleteBySlug`).
- **[NEW] `src/server/api/papers/domain/services/paper.service.ts`**
  - Regras de negócio: listagem ordenada (`featured DESC, publishedAt DESC, createdAt DESC`), filtros por `category`/`tag`, ocultação de `draft` fora de ambiente local/teste, normalização de `readingTimeMinutes`, detecção de conflito de `slug` (`ConflictException`) e ausência (`NotFoundException`).
- **[NEW] `src/server/api/papers/outbound/adapters/typeorm-paper.repository.ts`**
  - Implementação TypeORM usando `@InjectRepository(PaperEntity)`.
- **[NEW] `src/server/api/papers/outbound/seed/initial-papers.data.ts`**
  - Conteúdo completo e autoral em PT-BR dos dois papers (sem clichês de IA, sem travessão `—` ou `–`, linguagem direta e técnica):
    1. **Paper 1 (`harness-como-multiplicador-de-modelos`):**
       - *Tese:* um harness bem projetado faz modelos fracos ou econômicos entregarem no patamar de modelos de ponta, com melhor custo-benefício (ainda que consumam mais passos, tempo ou tokens totais).
       - *Mecanismo central:* transformar processo em regra executável e versionada (`.agents/`, Lines & Stations com revisão independente, `send_task`, permissões explícitas por estação, hooks determinísticos e skills sob demanda).
       - *Trade-off honesto:* explica por que o ganho está na relação qualidade entregue por dólar e na eliminação de retrabalho, não necessariamente em latência ou contagem bruta de tokens.
       - *Bloco `benchmarks` (`status: 'pending'`):* espaço estruturado e explícito reservado para os benchmarks que serão rodados na outra thread (Terminal-Bench 2.0, SWE-bench Verified, Sequência Stateful Multi-Tarefa e Engenharia Multi-Restrição; comparação `modelo compacto sozinho` vs `modelo compacto + Lilka Harness` vs `modelo de ponta`, rastreando `pass@1`, `pass^k`, custo efetivo em USD, latência e tokens).
    2. **Paper 2 (`processos-e-pessoas-na-era-da-ia`):**
       - *Tese:* na era da IA, processo ficou fácil; quem tem coragem e vontade se destaca em ordens de grandeza.
       - *Estrutura baseada nos 3 Ps da gestão:*
         - **Processos:** deixou de ser gargalo operacional caro e virou gerenciar IA (orquestrar agentes, regras, gates e auditoria).
         - **Produto:** deixou de ser barreira técnica isolada e passou a ser a ideia que cria afinidade para as pessoas certas quererem trabalhar juntas.
         - **Pessoas:** tornou-se o cerne absoluto; coragem para decidir, iniciativa e vontade genuína viram o multiplicador definitivo.
- **[NEW] `src/server/api/papers/outbound/seed/paper-seed.service.ts`**
  - `OnApplicationBootstrap` idempotente: insere cada paper inicial apenas se o `slug` ainda não existir no banco (preservando edições futuras). Respeita `LILKA_DISABLE_PAPERS_SEED === 'true'`.
- **[NEW] `src/server/api/papers/inbound/controllers/papers.controller.ts`**
  - `@Controller('v1/papers')`:
    - `GET /v1/papers` (público; `includeDrafts` permitido apenas em `DEV`/`TEST`)
    - `GET /v1/papers/:slug` (público; `draft` bloqueado com `404` fora de `DEV`/`TEST`)
    - `POST /v1/papers` (bloqueado com `403` fora de `DEV`/`TEST`)
    - `PATCH /v1/papers/:slug` (bloqueado com `403` fora de `DEV`/`TEST`)
    - `DELETE /v1/papers/:slug` (bloqueado com `403` fora de `DEV`/`TEST`)
- **[NEW] `src/server/api/papers/papers.module.ts`**
  - Registra `TypeOrmModule.forFeature([PaperEntity])`, `PapersController`, `PaperService`, `PaperRepository -> TypeOrmPaperRepository`, `PaperSeedService`.
- **[NEW] `src/server/api/database/migrations/1730000003200-PapersSchema.ts`**
  - Cria tabela `"api_paper"` e índice em `("status", "publishedAt")` compatível com PostgreSQL (seguindo exatamente `InitialApiSchema` e `DesktopSignIn`).

#### Arquivos a modificar
- **[MODIFY] `src/server/api/app.module.ts`**: importar `PapersModule`.
- **[MODIFY] `src/server/api/database/entities.registry.ts`**: adicionar `PaperEntity` a `API_ENTITIES`.
- **[MODIFY] `src/server/api/database/migrations.registry.ts`**: adicionar `PapersSchema1730000003200` a `API_MIGRATIONS`.

---

### Fase 2 — Cliente da API, Config, SEO e Roteamento no Website (`src/client/website/`)

Objetivo: Conectar o website à Platform API local de forma tipada e resiliente, adicionar as rotas `/papers` e `/papers/:slug` e manter SEO e navegação consistentes.

#### Arquivos a criar
- **[NEW] `src/client/website/lib/papers-api.ts`**
  - Tipos públicos (`PaperSummary`, `PaperDetail`, `PaperBenchmarksBlock`, `PaperBenchmarkEntry`), parsing defensivo e funções `fetchPapers(apiUrl, signal)` e `fetchPaperBySlug(apiUrl, slug, signal)` contra `${apiUrl}/v1/papers`.
- **[NEW] `src/client/website/lib/paper-markdown.ts`**
  - Extração determinística de headings (`##` / `###`) com geração de IDs estáveis (`slugifyHeading`) para o sumário lateral (TOC) e ancora `#benchmarks` quando aplicável.

#### Arquivos a modificar
- **[MODIFY] `src/client/website/config.ts`**:
  - Adicionar `VITE_LILKA_API_URL` (opcional, validado como HTTP(S) URL, fallback `http://127.0.0.1:3001`) expondo `lilkaApiUrl`.
- **[MODIFY] `src/client/website/vite.config.ts`**:
  - Propagar `VITE_LILKA_API_URL` se configurada no ambiente, mantendo fallback padrão sem quebrar `vite-config.test.ts`.
- **[MODIFY] `src/client/website/seo.ts`**:
  - Registrar `/papers` (`title: 'Papers | Lilka'`, `lang: 'pt-BR'`, `canonicalPath: '/papers'`, `noindex: true`) e suporte dinâmico para `/papers/:slug` (também `noindex: true` e `lang: 'pt-BR'`), além de helper para atualizar título/descrição ao carregar um paper específico.
- **[MODIFY] `src/client/website/App.tsx`**:
  - Rotear `/papers` para `<PapersPage />` e `/papers/:slug` para `<PaperDetailPage slug={slug} />`.
- **[MODIFY] `src/client/website/copy/landing.pt.ts`**, **`src/client/website/LandingPage.tsx`** e **`src/client/website/components/SiteFooter.tsx`**:
  - Adicionar link `Papers` (`/papers`) na barra de navegação superior, menu mobile e rodapé da landing (e no `SiteFooter` compartilhado), sem introduzir caracteres proibidos (`—` / `–`) nos textos testados.

---

### Fase 3 — Interface Editorial de Papers (`src/client/website/`)

Objetivo: Construir a página de listagem e a página de leitura de paper com estética editorial limpa (referência Anthropic/OpenAI Research) sobre os tokens visuais do Lilka.

#### Arquivos a criar
- **[NEW] `src/client/website/papers.css`**
  - Escopo isolado em `.papers-page` reaproveitando tokens de `.lilka-landing` (`#0b0d10`, superfícies dark-glass, `Inter` + `DM Mono`).
  - Conformidade com `modern-web-guidance`:
    - Tipografia em `rem` com `clamp()`, `line-height` sem unidade, coluna de leitura limitada a `66ch`, `text-wrap: balance` em headings e `text-wrap: pretty` no corpo.
    - Grid + Subgrid nos cards de publicação para alinhamento uniforme de metadados e CTAs.
    - Wrapper de tabela responsiva com `container-type: inline-size`, `position: sticky` nos cabeçalhos e modo empilhado em `@container (inline-size < 600px)`.
    - Respeito estrito a `.is-reduced` / `prefers-reduced-motion` e sem avisos de `noDescendingSpecificity` do Biome.
- **[NEW] `src/client/website/components/PaperBenchmarksSection.tsx`**
  - Componente dedicado para a seção de benchmarks (`#benchmarks`):
    - Quando `status === 'pending'`: exibe aviso transparente de bateria em andamento, metodologia planejada, chips de suítes e métricas rastreadas, e tabela de comparação pré-estruturada (`Modelo compacto sozinho`, `Modelo compacto + Lilka Harness`, `Modelo de ponta sozinho`) com células explícitas `"Aguardando bateria"`.
    - Quando `status === 'partial' | 'complete'`: renderiza os resultados reais com tabela responsiva completa (`Modelo`, `Harness`, `Suite`, `Resultado`, `Custo (USD)`, `Latência`, `Tokens`, `Notas`).
- **[NEW] `src/client/website/PapersPage.tsx`**
  - Header compartilhado no estilo da landing (`LilkaWordmark`, links `Produto`, `Papers`, CTA `Baixar Lilka`).
  - Hero editorial (`Lilka Research`, título `Papers`, subtítulo conciso, filtros de categoria acessíveis com `aria-pressed`).
  - Card de destaque (*Featured*) para o paper principal (Paper 1) + lista/grid editorial dos demais papers (Paper 2 e futuros).
  - Estados claros de carregamento (skeleton respeitando reduced motion), filtro vazio e erro de conexão com a API local (com botão `Tentar novamente` e endereço da API consultada).
- **[NEW] `src/client/website/PaperDetailPage.tsx`**
  - Navegação de retorno `<- Papers`, metadados completos (categoria, badge de status, data formatada em `pt-BR`, autores, tempo de leitura, tags).
  - Cabeçalho editorial + caixa destacada **Tese central** (`paper.summary`).
  - Layout em duas colunas no desktop: artigo principal em Markdown (`react-markdown` + `remark-gfm`, headings com IDs âncora, tabelas responsivas, blockquotes) + sumário lateral sticky (`Sumário`).
  - Renderização condicional de `<PaperBenchmarksSection />` quando `paper.benchmarks` estiver presente.
  - Navegação inferior **Continuar lendo** listando outros papers publicados.

---

### Fase 4 — Testes Automatizados, Gates de Qualidade e Validação Local Real

Objetivo: Garantir cobertura unitária, integração real com SQLite, DOM do website, conformidade com todos os checks do repositório e prova de funcionamento local ponta a ponta.

#### Arquivos de teste a criar / atualizar
- **[NEW] `test/unit/server/api/papers/paper.service.test.ts`**
  - Testa listagem/ordenação, filtros, cálculo de tempo de leitura, proteção de `draft`, conflito de `slug` duplicado e validação Zod.
- **[NEW] `test/integration/server/api/papers-api.integration.test.ts`**
  - Sobe `PapersModule` com Fastify + SQLite temporário real e valida:
    1. Seed idempotente na inicialização (exatamente 2 papers criados; re-executar o seed não duplica nem sobrescreve edições).
    2. `GET /v1/papers` e `GET /v1/papers/:slug` retornam os 2 papers com `benchmarks` estruturado no Paper 1.
    3. `POST /v1/papers`, `PATCH /v1/papers/:slug` (simulando atualização futura dos resultados de benchmark no Paper 1) e `DELETE /v1/papers/:slug` funcionam em `DEV`/`TEST`.
    4. Escritas (`POST`/`PATCH`/`DELETE`) e leitura de `draft` falham com `403`/`404` quando `NODE_ENV=PRD`.
- **[NEW] `test/unit/client/website/PapersPage.dom.test.tsx`**
  - Valida renderização de `/papers` (featured card, filtros, estado de erro da API) e `/papers/:slug` (Markdown, TOC, `PaperBenchmarksSection` nos estados `pending` e `complete`, navegação de volta e acessibilidade/reduced-motion) com `fetch` stubado.
- **[MODIFY] `test/unit/client/website/config.test.ts`** — cobrir `lilkaApiUrl` padrão, override via `VITE_LILKA_API_URL` e rejeição de URL inválida.
- **[MODIFY] `test/unit/client/website/seo.test.ts`** — cobrir `/papers` e `/papers/:slug` com `noindex: true` e `lang: 'pt-BR'`.

## 4. Plano de Verificação

### Verificações Automatizadas
```bash
# 1. Testes unitários e de integração dos papers (API + Website)
rtk bun --config=src/infrastructure/repo/configs/bunfig.toml test test/unit/server/api/papers/ test/integration/server/api/papers-api.integration.test.ts
rtk bun run test:website

# 2. Build de produção do website e checagem completa do repositório
rtk bun run build:website
rtk bun run check
rtk bun run generate:check
```

### Verificação Manual / E2E Local (executada antes de devolver)
1. Iniciar localmente a Platform API (`PORT=3001`) com SQLite local e confirmar via `curl`:
   - `GET http://127.0.0.1:3001/v1/papers` retorna os 2 papers semeados no banco SQLite.
   - `GET http://127.0.0.1:3001/v1/papers/harness-como-multiplicador-de-modelos` retorna o Paper 1 completo com `benchmarks.status === "pending"`.
   - `GET http://127.0.0.1:3001/v1/papers/processos-e-pessoas-na-era-da-ia` retorna o Paper 2 completo.
2. Iniciar o servidor Vite do website (`http://localhost:5179`) e validar visualmente/programaticamente que `/`, `/papers`, `/papers/harness-como-multiplicador-de-modelos` e `/papers/processos-e-pessoas-na-era-da-ia` carregam os dados reais da API sem erros de console ou CORS.
3. Documentar o comando rápido para visualizar localmente e o exemplo exato de `PATCH /v1/papers/harness-como-multiplicador-de-modelos` para quando os benchmarks estiverem prontos.
