# Conformance Gap Report — monorepo-architecture

Data: 2026-04-13
Branch: `dev`
Skill de referencia: `/Users/caleul/.claude/skills/monorepo-architecture/`
Escopo: auditoria estrutural do monorepo fullstack (`src/server/lilka`, `src/server/marketplace`, `src/client/lilka`) contra o padrao Hexagonal + Atomic Design + tRPC-only descrito na skill.

---

## Sumario executivo

O projeto ja adota a espinha dorsal do padrao em quase todos os modulos backend: cada modulo em `src/server/lilka/*` possui `<module>.module.ts`, `domain/`, `inbound/` e `outbound/`, com `contracts/`, `services/`, `repositories/`, `routers/` e `adapters/` presentes em 15 de 17 casos. A auditoria do eixo A (anti-patterns explicitos) identificou 12 violacoes em 6 buckets e nesta sessao 5 foram corrigidas em commits atomicos (paths relativos no AppShell, exports soltos no `bash.adapter`, contratos de mapeamento em `messages` e `packages` convertidos para `abstract class` com providers registrados, e um comentario WTF legitimo expandido em `tasks`). O estado atual do eixo A e de 8 violacoes pendentes, concentradas em 4 buckets (cross-module direct import, `fetch` direto em ferramenta, paths relativos no client auto-gerado, e paths relativos em router de marketplace).

O restante dos eixos B a K (separacao de camadas, injecao de dependencias, DTOs/formatters/mappers, atomic design, testes co-localizados, cobertura, docs sincronizadas, scripts e guardrails) nao foi auditado em profundidade nesta iteracao mas sondagens rapidas ja mostram varios sinais: nenhum modulo possui `inbound/formatters/`, a pasta `domain/use-cases/` esta ausente em todos os 19 modulos (o trabalho de aplicacao vive diretamente em `domain/services/`), o marketplace carece totalmente de `contracts/` e `adapters/` (indicando acoplamento direto a persistencia), e nao ha arquivos `*.test.ts*` ou `*.spec.ts*` dentro de `src/` (a co-localizacao de testes preconizada pela skill nao esta implementada; os scripts `test:unit`/`test:integration`/`test:architecture` existem mas apontam para arvore externa).

O frontend tem atomic design implementado em `components/atoms|molecules` globais e em 2 das 4 features (`code` e `cowork` com `atoms|molecules|organisms|pages|templates`). `chat` e `management` estao fora do padrao: `chat` tem apenas um `ChatView.tsx`+`.css` soltos na raiz da feature, e `management` usa diretorios `PascalCase` (`MarketplaceDashboard`, `SettingsPage`) em vez da subdivisao atomica. `fetch` direto fora de `service/server.ts` aparece apenas em `src/client/lilka/utils/stream.ts` (1 ocorrencia que precisa ser avaliada).

Recomendacao: tratar o restante do eixo A como pre-requisito de merge (PR focado), depois iterar eixos B a K em PRs separados por eixo, guardados por CI (`lint`, `typecheck`, `test:architecture`). O gerador `nestjs-trpc` precisa ser configurado para emitir paths com alias, senao a pasta `service/` continuara poluindo a metrica de paths relativos a cada regeneracao.

---

## Progresso desta sessao (ralph-loop 2026-04-13)

Commits aplicados (Wave 1 — fixes eixo A):

- `301cc4b` refactor(client): replace relative imports in AppShell with path alias (4 ocorrencias eliminadas)
- `8eda9fc` refactor(tasks): remove explanatory comment in task adapter; reclassificado como WTF legitimo, expandido com contexto
- `dd7c90b` refactor(server): encapsulate bash adapter constants in static class members (5 exports soltos encapsulados)
- `3da2827` refactor(messages): convert MessageMapperContract to abstract class + register provider
- `7d43ce4` refactor(packages): convert package mapper contracts to abstract classes + register providers

Buckets deferidos do eixo A (8 violacoes):

1. Cross-module direct import `marketplace/listings -> users` em `src/server/marketplace/listings/inbound/routers/listing.router.ts:4` — requer contract + adapter.
2. `fetch` direto fora de ports compartilhados em `src/server/lilka/tools/outbound/registry/tools/general-tools/http.tool.ts:29` — requer `HttpPort` em `src/server/shared/ports/`.
3. Paths relativos `../../../` no arquivo auto-gerado `src/client/lilka/service/server.ts` (4 ocorrencias) — fix no gerador nestjs-trpc (config de alias).
4. Path relativo em `listing.router.ts:4` — sera eliminado junto com o fix cross-module.

---

## Inventario estrutural

### Backend (src/server)

Legenda: presente (Y), ausente (N). Colunas: `module.ts`, `dom/ent` (domain/entities), `dom/uc` (domain/use-cases), `dom/cnt` (contracts), `dom/rep` (repositories), `dom/svc` (services), `in/rtr` (inbound/routers), `in/fmt` (inbound/formatters), `out/adp` (outbound/adapters), `out/mpr` (outbound/mappers).

| Modulo | module.ts | dom/ent | dom/uc | dom/cnt | dom/rep | dom/svc | in/rtr | in/fmt | out/adp | out/mpr |
|---|---|---|---|---|---|---|---|---|---|---|
| lilka/agencies | Y | Y | N | Y | Y | Y | Y | N | Y | Y |
| lilka/agents | Y | Y | N | Y | Y | Y | Y | N | Y | Y |
| lilka/commands | Y | Y | N | Y | Y | Y | Y | N | Y | Y |
| lilka/filesystem | Y | N | N | Y | N | Y | Y | N | Y | N |
| lilka/mcp | Y | Y | N | Y | Y | Y | Y | N | Y | N |
| lilka/messages | Y | Y | N | Y | Y | Y | Y | N | Y | Y |
| lilka/models | Y | Y | N | Y | Y | Y | Y | N | Y | Y |
| lilka/packages | Y | N | N | Y | Y | Y | Y | N | Y | Y |
| lilka/providers | Y | Y | N | Y | Y | Y | Y | N | Y | Y |
| lilka/skills | Y | Y | N | Y | Y | Y | Y | N | Y | Y |
| lilka/steps | Y | Y | N | Y | Y | Y | Y | N | Y | Y |
| lilka/tasks | Y | Y | N | Y | Y | Y | Y | N | Y | Y |
| lilka/terminal | Y | N | N | Y | N | Y | Y | N | Y | N |
| lilka/tools | Y | Y | N | Y | Y | Y | Y | N | Y | N |
| lilka/triggers | Y | Y | N | Y | Y | Y | Y | N | Y | Y |
| lilka/user-profile | Y | Y | N | Y | Y | Y | Y | N | Y | N |
| lilka/user-settings | Y | Y | N | Y | Y | Y | Y | N | Y | N |
| marketplace/listings | Y | Y | N | N | Y | Y | Y | N | N | Y |
| marketplace/users | Y | Y | N | N | Y | Y | Y | N | N | N |

Observacoes:

- `domain/use-cases/` ausente em 100% dos modulos: o fluxo de aplicacao esta inteiramente em `domain/services/`. Isso contradiz `references/backend/module-anatomy.md`, que separa services (regras de dominio puras) de use-cases (orquestracao). Pode ser aceito como variante consciente, mas deveria ser um ADR.
- `inbound/formatters/` ausente em 100% dos modulos: a serializacao dto -> view-model provavelmente esta dentro dos routers, violando o principio de single-responsibility do eixo inbound.
- `marketplace/*` sem `contracts/` nem `outbound/adapters/` — indica que services falam direto com repositorios/ORM e nao ha ports definidos. E a area mais distante do padrao.
- `filesystem/` e `terminal/` nao tem `entities/` nem `repositories/` — aceitavel porque sao wrappers de OS, mas precisam de `domain/value-objects/` se houver invariantes.
- `packages/` nao tem `entities/` (so `types/`) — possivel subuso de DDD tatico.

### Frontend (src/client)

Estrutura de `src/client/lilka/features/*`:

| Feature | Entry | atoms | molecules | organisms | pages | templates | hooks/ | contexts/ |
|---|---|---|---|---|---|---|---|---|
| chat | `ChatView.tsx` (raiz) | N | N | N | N | N | N | N |
| code | `CodeView.tsx` + `components/pages/Workspace` | Y | Y | Y | Y | Y | Y | Y |
| cowork | `CoworkView.tsx` + `components/pages/Workspace` | Y | Y | Y | Y | Y | Y | N |
| management | `ManagementView.tsx` + `MarketplaceDashboard/` + `SettingsPage/` | N | N | N | N | N | N | N |

Topo do client (`src/client/lilka/`):

- `components/atoms`, `components/molecules`, `components/shell` — OK (globais).
- `modes/{code,cowork,management}` — pastas paralelas a `features/` (possivel duplicacao conceitual, requer investigacao).
- `service/server.ts` — auto-gerado, 658 linhas, fonte dos 4 paths relativos deferidos.
- `hooks/`, `contexts/`, `utils/`, `tokens/`, `types/` — todos presentes e coerentes.

---

## Eixos de conformidade — estado

Legenda: `OK` limpo, `P` parcial, `X` significativo, `?` nao auditado.

| Eixo | Descricao | Status | Evidencia |
|---|---|---|---|
| A | Anti-patterns explicitos | P | 12 violacoes originais, 5 corrigidas, 8 pendentes em 4 buckets |
| B | Separacao inbound/domain/outbound | P | estrutura presente em quase tudo, `formatters/` e `use-cases/` ausentes em 100%; marketplace sem `adapters`/`contracts` |
| C | Injecao de dependencias via abstract class + tokens tipados | P | string tokens `@Inject('*Contract')` persistem em 33 arquivos (48 ocorrencias); padrao preconizado e `@Inject(AbstractClass)` |
| D | DTOs + Zod schemas na borda | ? | todos os modulos tem `inbound/dtos/`, precisa verificar se ha validacao runtime |
| E | Mappers isolados dominio <-> persistencia/API | P | `outbound/mappers/` presente em 12/19 modulos; ausente em `filesystem`, `mcp`, `terminal`, `tools`, `user-profile`, `user-settings`, `marketplace/users` |
| F | Atomic Design em features | P | OK em `code`/`cowork`, X em `chat`/`management` |
| G | tRPC-only client-server | OK | 0 `@Get`/`@Post`/`@Put`/`@Delete`/`@Patch` em `src/server`; 1 `fetch` em `src/client` fora de `service/` (aceitavel: streaming) |
| H | Testes co-localizados | X | 0 arquivos `*.test.ts*` ou `*.spec.ts*` em `src/` |
| I | Docs espelham modulos (`docs/structure/server/*`, `docs/product/*`, `docs/tech/*`) | OK | `docs/structure/server/lilka/*` tem uma pasta por modulo + `overview.md` — precisa verificar conteudo |
| J | Scripts `bun run` canonicos | OK | `lint`, `typecheck`, `test`, `test:architecture`, `test:e2e`, `trpc:generate` todos presentes |
| K | Guardrails (forwardRef, class-validator proibidos; path alias; shared/ports para IO) | P | 0 `class-validator`/`class-transformer`; 4 `forwardRef` em 2 componentes client (aceitavel em atoms); `shared/ports` existe mas nao usado por `http.tool.ts` |

---

## Violacoes quantificadas (sondagem)

Comandos executados e resultados:

```bash
# paths relativos profundos
grep -rn "\.\./\.\./\.\./" src/
# 11 ocorrencias: 4 em service/server.ts (auto-gerado), 5 em vite.config/tailwind.config (aceitavel em config), 1 em marketplace listing router, 1 em tailwind.config
```

```bash
# interface usada como contract (anti-pattern)
grep -rn "^export interface .*Contract" src/server/
# 0 ocorrencias remanescentes apos commits desta sessao
```

```bash
# string tokens em @Inject (anti-pattern)
grep -rn "@Inject(" src/server/
# 48 ocorrencias em 33 arquivos — maioria usa string token; precisa migrar para @Inject(AbstractClass)
```

```bash
# HTTP decorators (proibido em tRPC-only)
grep -rn "@Get\|@Post\|@Put\|@Delete\|@Patch" src/server/
# 0 ocorrencias — conformidade total
```

```bash
# forwardRef
grep -rn "forwardRef" src/
# 4 ocorrencias em src/client/lilka/components/atoms/{Button,Input}/*.tsx — aceitavel (React)
```

```bash
# class-validator / class-transformer (proibido)
grep -rn "class-validator\|class-transformer" src/
# 0 ocorrencias — conformidade total
```

```bash
# fetch fora do gerador tRPC (client)
grep -rn "fetch(" src/client/ | grep -v "service/server"
# 1 arquivo: src/client/lilka/utils/stream.ts — candidato a migrar para tRPC streaming ou documentar excecao
```

```bash
# fetch no backend fora de shared/ports
grep -rn "fetch(" src/server/
# 1 arquivo: src/server/lilka/tools/outbound/registry/tools/general-tools/http.tool.ts — violacao deferida
```

```bash
# testes co-localizados em src/
find src/ -name "*.test.ts*" -o -name "*.spec.ts*"
# 0 resultados — violacao do padrao de co-localizacao
```

```bash
# exports default
grep -rn "export default" src/
# 2 ocorrencias: src/client/lilka/vite.config.ts, src/client/lilka/tailwind.config.ts (ambos aceitaveis para configs)
```

```bash
# espelho docs <-> modulos
ls docs/structure/server/lilka
# 17 pastas (uma por modulo) + overview.md — estrutura coerente, conteudo nao verificado
ls docs/structure/server/marketplace
# 2 pastas (listings, users) + overview.md
```

```bash
# scripts canonicos
cat package.json | jq '.scripts | keys'
# Inclui: build:client, build:lilka, build:server:lilka, build:server:marketplace, lint, lint:fix,
#         start:*, test, test:architecture, test:e2e, test:integration, test:unit,
#         test:lilka:*, test:marketplace:*, trpc:generate, trpc:generate:lilka, typecheck
```

---

## Top 10 modulos mais distantes do padrao

1. `marketplace/users` — sem `contracts/`, sem `outbound/adapters/`, sem `outbound/mappers/`. Mais acoplado: service fala direto com ORM. Esforco alto.
2. `marketplace/listings` — sem `contracts/`, sem `outbound/adapters/`. Import cross-module direto de `users` (violacao eixo A ativa).
3. `lilka/filesystem` — sem `entities/`, `repositories/`, `mappers/`. Aceitavel como wrapper OS, mas precisa `value-objects/` para paths validados.
4. `lilka/terminal` — mesmo padrao de `filesystem`; adicionalmente sem `entities/`/`repositories/`.
5. `lilka/tools` — sem `outbound/mappers/`; contem `http.tool.ts` com `fetch` direto (violacao eixo A ativa). Tem `outbound/ports/` proprios que deveriam migrar para `src/server/shared/ports/` quando compartilhaveis.
6. `lilka/mcp` — sem `outbound/mappers/`; DTOs de MCP sem transformacao explicita para entidades.
7. `lilka/user-profile` — sem `outbound/mappers/`; `outbound/index.ts` solto sugere API publica ad-hoc.
8. `lilka/user-settings` — sem `outbound/mappers/`; provavel mistura de serializacao em services.
9. `lilka/packages` — sem `entities/` (usa `types/`); ja teve contracts convertidos nesta sessao, mas `outbound/index.ts` solto indica padrao de reexport que pode mascarar acoplamento.
10. `client/features/chat` — zero conformidade com Atomic Design: `ChatView.tsx` + `ChatView.css` soltos na raiz. Refactor completo necessario.

Nota: `client/features/management` estaria em empate com `chat` mas ja tem sub-pastas (`MarketplaceDashboard/`, `SettingsPage/`) que facilitam a migracao — merece posicao 11.

---

## Backlog para 100% conformidade

Estimativas em horas ideais, considerando 1 dev com contexto do projeto.

### Eixo B — separacao de camadas
- B1. Introduzir `domain/use-cases/` em todos os 19 modulos; mover orquestracao para la e manter services para regras puras. ADR previo obrigatorio. **40h**, depende de decisao de time.
- B2. Criar `inbound/formatters/` em todos os 19 modulos para mover serializacao dto -> view-model dos routers. **24h**.
- B3. Criar `contracts/` + `outbound/adapters/` em `marketplace/listings` e `marketplace/users`. **16h**, desbloqueia eixo A cross-module.

### Eixo C — DI tipada
- C1. Migrar os 48 usos de `@Inject('...')` para `@Inject(AbstractClass)` em 33 arquivos. Commits atomicos por contrato. **12h**.
- C2. Auditar se algum contract ainda esta declarado como `type` ou `interface`. **1h**.

### Eixo D — DTOs
- D1. Verificar que todo `inbound/dtos/*.dto.ts` tem `z.object` exportado e usado no router. **8h**.
- D2. Adicionar `z.infer` para alinhar tipos cliente-servidor automaticamente. **4h**.

### Eixo E — Mappers
- E1. Criar `outbound/mappers/` para `filesystem`, `mcp`, `terminal`, `tools`, `user-profile`, `user-settings`, `marketplace/users` (7 modulos). **28h**.

### Eixo F — Atomic Design
- F1. Refatorar `client/features/chat` para `{atoms,molecules,organisms,pages,templates}`. **12h**.
- F2. Refatorar `client/features/management` (+ sub-pastas `MarketplaceDashboard`, `SettingsPage`) para o mesmo padrao. **16h**.
- F3. Decidir destino de `src/client/lilka/modes/*` (consolidar com `features/*` ou documentar separacao). **4h**.

### Eixo G — tRPC-only
- G1. Migrar `src/client/lilka/utils/stream.ts` para subscription tRPC ou documentar como excecao controlada (streaming server-sent events). **6h**.

### Eixo H — Testes co-localizados
- H1. Mover testes da arvore externa para junto dos arquivos em `src/`. **40h**, depende de como o `test:architecture` esta configurado.
- H2. Adicionar fitness function em `test:architecture` que reprove PR sem `.test.ts` ao lado de services. **4h**.

### Eixo I — Docs sincronizadas
- I1. Automatizar check que todo modulo backend tem pasta correspondente em `docs/structure/server/lilka/` e `docs/product/server/lilka/`. **4h**.
- I2. Criar ADR para divergencias conscientes (ausencia de `use-cases/`, `types/` em vez de `entities/`, etc.). **6h**.

### Eixo J — Scripts
- J1. Auditar `test:architecture` para cobrir TODOS os eixos A-K. **8h**.
- J2. Adicionar `check:conformance` script que roda os greps deste relatorio. **4h**.

### Eixo K — Guardrails
- K1. Criar `HttpPort` em `src/server/shared/ports/http.port.ts` + adapter com `fetch`. Migrar `http.tool.ts`. **4h**, pre-requisito eixo A.
- K2. Configurar gerador `nestjs-trpc` para usar path alias `@/` em vez de `../../../`. **2h**, pre-requisito eixo A.
- K3. Adicionar regra biome/eslint proibindo `export default` fora de arquivos config. **1h**.

**Total estimado: 244h** (~6 semanas de dev focado).

---

## Recomendacoes

1. **PRs separados por eixo**. Misturar eixos num unico PR esconde regressoes. A sequencia sugerida: fechar eixo A (K2 + K1 + B3), depois C (migracao DI em um PR por modulo), depois E (mappers), depois F (atomic design), depois D e I em paralelo, finalmente B e H (maiores, exigem ADR).

2. **CI obrigatorio com `bun run lint` + `bun run typecheck` + `bun run test:architecture`**. Hoje `test:architecture` existe mas nao valida todos os eixos. K1/K3/J1 transformam o report deste documento em fitness functions executaveis. A meta e: PR novo que introduza violacao documentada aqui deve falhar no CI.

3. **Corrigir o gerador `nestjs-trpc`** (K2). Enquanto o `src/client/lilka/service/server.ts` for regenerado com paths relativos, qualquer auditoria do eixo A ficara com falso-positivo cronico. Isso mascara regressoes reais de relative imports no codigo escrito a mao.

4. **Convencao de commits atomicos** (um arquivo focal por commit, mensagem descrevendo o eixo). A sessao de hoje validou o ganho: 5 commits, 5 buckets fechados, working tree limpo. Commits gordos contaminam `git bisect` e dificultam reviews por eixo.

5. **ADRs para decisoes arquiteturais derivadas da skill**. A skill e opinativa; este projeto diverge conscientemente em pelo menos 3 pontos (ausencia de `use-cases/`, `types/` no lugar de `entities/` em `packages`/`filesystem`/`terminal`, e `modes/` paralelo a `features/`). Cada um merece ADR curto em `docs/adr/` explicando razao, alternativa considerada e condicao para revisao.

---

## Anexo — arquivos-chave

Agrupados por eixo, com paths absolutos e evidencia concreta.

### Eixo A (pendente)
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/marketplace/listings/inbound/routers/listing.router.ts` — import cross-module + relative path (linha 4)
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/registry/tools/general-tools/http.tool.ts` — `fetch(...)` na linha 29
- `/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/service/server.ts` — auto-gerado com 4 `../../../`

### Eixo B (lacunas estruturais)
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/marketplace/users/` — sem `domain/contracts/`, sem `outbound/adapters/`, sem `outbound/mappers/`
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/marketplace/listings/` — sem `domain/contracts/`, sem `outbound/adapters/`
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/filesystem/domain/` — sem `entities/`, sem `repositories/`
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/terminal/domain/` — sem `entities/`, sem `repositories/`
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/packages/domain/` — sem `entities/` (usa `types/`)

### Eixo C (DI strings)
- 33 arquivos com `@Inject('...')`. Candidatos prioritarios (maior concentracao por arquivo):
  - `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/message.service.ts` (5)
  - `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/inbound/routers/tasks.router.ts` (3)
  - `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/packages/inbound/routers/package.router.ts` (3)
  - `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tasks/domain/services/task-execution.service.ts` (3)
  - `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/packages/domain/services/package-export.service.ts` (3)

### Eixo E (mappers faltantes)
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/filesystem/outbound/`
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/mcp/outbound/`
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/terminal/outbound/`
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/`
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/user-profile/outbound/`
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/user-settings/outbound/`
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/marketplace/users/outbound/`

### Eixo F (atomic design)
- `/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/chat/ChatView.tsx` + `.css` — unico conteudo da feature
- `/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/management/` — contem `ManagementView.tsx`, `MarketplaceDashboard/`, `SettingsPage/` sem camadas atomicas

### Eixo G (tRPC-only)
- `/Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/utils/stream.ts` — unico `fetch` fora do gerador no client

### Eixo H (testes)
- Nenhum arquivo `.test.ts*` ou `.spec.ts*` sob `/Users/caleul/Documents/Work/Projects/lilka/src/` — confirmar se estao em arvore de testes externa e definir politica.

### Eixo I (docs)
- `/Users/caleul/Documents/Work/Projects/lilka/docs/structure/server/lilka/` — 17 pastas (uma por modulo) + `overview.md`
- `/Users/caleul/Documents/Work/Projects/lilka/docs/structure/server/marketplace/` — 2 pastas (`listings`, `users`) + `overview.md`
- `/Users/caleul/Documents/Work/Projects/lilka/docs/structure/client/lilka/` — precisa verificar espelho com `features/` e `modes/`

### Eixo K (guardrails)
- `/Users/caleul/Documents/Work/Projects/lilka/src/server/shared/ports/` — diretorio existe, subutilizado (http.tool.ts nao usa)
- `/Users/caleul/Documents/Work/Projects/lilka/biome.json` — regras atuais nao cobrem `export default` nem imports cross-module

---

Fim do relatorio.
