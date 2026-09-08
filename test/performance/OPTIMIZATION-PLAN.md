> Revisão na dev: este é um plano histórico de hipóteses, não uma autorização para otimizar contratos. Os valores abaixo não foram recapturados como baselines nesta integração. O caso de parse inclui structuredClone; subtrair seu tempo do tempo de redação não isola validação. Bootstrap usa três módulos, não o servidor completo. Happy DOM não mede layout/paint. CoV entre operações não estabelece confiança estatística entre execuções. Preservar redação e validação até medir cada fronteira e provar as invariantes.

# Plano de Otimização da Lilka — orientado por evidência

Este documento traduz as métricas coletadas pelo harness (`test/performance/`)
em um plano de ação priorizado. Cada item cita o número que o motiva, a hipótese
de causa (verificada no código-fonte), a proposta, uma estimativa de
impacto × esforço × risco, e **como medir** se a mudança funcionou.

> **Ambiente das medições:** Apple M3 Max, 14 cores, 36 GiB, Bun 1.4.0, macOS
> arm64. Números são relativos a este host; use os baselines em
> `test/performance/baselines/` para comparar mudanças no mesmo ambiente.
>
> **Regra de ouro:** cada proposta abaixo é uma _hipótese_ até ser medida contra
> o baseline. Nenhuma foi implementada. Antes de otimizar, capture/atualize o
> baseline; depois rode com `--fail-on-regression` para provar o ganho sem
> regressão em outros casos.

## Resumo executivo (ordenado por prioridade)

| # | Alvo | Evidência (p50) | Impacto | Esforço | Risco | Prioridade |
|---|------|-----------------|---------|---------|-------|------------|
| 1 | Redação redundante no parse de snapshot | parse/large **19.9ms**, redact **10.8ms** (54%) | Alto | Baixo | Médio | **P0** |
| 2 | Validação Zod do snapshot | validate ≈ **9ms** (parse − redact) | Alto | Médio | Médio | **P1** |
| 3 | Prefixing de paths no git status | prefix-only(5k) **3.4ms** | Médio | Baixo | Baixo | **P1** |
| 4 | Overhead de procedure tRPC | ~3–6× o HTTP cru | Médio | Médio | Médio | **P2** |
| 5 | Custo de bootstrap do servidor | **~100ms** p50 | Médio | Alto | Alto | **P3** |
| 6 | Render de listas grandes no cliente | mount 200 linhas **34ms** | Médio | Médio | Médio | **P2** |

Casos de microbench sub-µs (`pure-functions`, parse de git puro) têm CoV de
60–800% e **não** são alvos confiáveis ainda — precisam de mais iterações antes
de qualquer conclusão. Ficam de fora do plano por enquanto (ver "Higiene de
medição").

---

## P0 — Redação redundante no `z.preprocess` do snapshot

**Evidência.** `ProjectSnapshotSchema.parse/large` (1.7 MiB) = **19.9ms p50**
(CoV 4% — altíssima confiança). Desse total, `redactProjectSnapshotValue` sozinho
= **10.8ms** (≈54%). `JSON.parse` do mesmo payload custa só 1.66ms.

**Hipótese de causa (verificada).** Em
`src/server/shared/schemas/project-snapshot.schema.ts`, `ProjectSnapshotSchema`
é um `z.preprocess((value) => { const redacted = redactProjectSnapshotValue(value); ... })`.
Ou seja, **todo** `.parse` redige o grafo inteiro antes de validar — recursivo,
com 6 regexes por string e `Object.fromEntries(...map(...))` que **realoca** cada
objeto. A migração real (v6/v7 → v8) só ocorre quando `schemaVersion ∈ {6,7}`,
mas a redação roda para **todos**, inclusive snapshots já v8 no caminho quente de
build/apply/sync.

**Proposta.** Separar redação de validação. A redação é uma preocupação de
segurança de _saída_ (não vazar segredo em snapshot/trace/log), não de _parse_.
Opções:
- (a) Mover a redação para o ponto onde o snapshot é **serializado para fora**
  (export/sync/trace), e deixar `ProjectSnapshotSchema.parse` só validar +
  migrar. Ganho estimado: ~50% no parse.
- (b) Se a redação precisar continuar no parse por invariante de segurança,
  torná-la _short-circuit_: pular subárvores sem strings, e evitar realocar
  objetos que não mudaram (retornar o mesmo ref quando nada foi redigido).

**Impacto:** Alto (metade de 19.9ms, num caminho por-sync). **Esforço:** Baixo–Médio.
**Risco:** Médio — mexe num invariante de segurança; exige garantir que nenhum
caminho de saída perca a redação. Cobrir com o eval `redaction/no-secret-leak`.

**Como medir.**
```bash
bun run test:bounded -- bun test/performance/micro/project-snapshot.bench.ts --update-baseline   # antes
# aplicar mudança
bun run test:bounded -- bun test/performance/micro/project-snapshot.bench.ts --fail-on-regression
bun run test:bounded -- bun test/performance/eval/deterministic.eval.ts   # redação ainda 1.0
```
Sucesso = `ProjectSnapshotSchema.parse/large` cai para ~9–11ms **e**
`redaction/no-secret-leak` continua 1.0.

---

## P1 — Validação Zod do snapshot

**Evidência.** Removendo a redação, sobra ≈ **9ms** de validação Zod pura
(19.9 − 10.8). `ToolPackArtifactV1.safeParse` (12 tools) já mostrava ~110µs, e o
snapshot é uma ordem de grandeza maior.

**Hipótese de causa.** O schema do snapshot é grande e profundo (coleções até
10k itens, aninhamento até 5k), com muitos `z.union`, `z.record`, `z.enum` e
`.default()`. Zod v4 revalida todo o grafo a cada parse.

**Proposta.** Duas frentes, medir cada uma isolada:
- Trocar `.parse` por caminhos mais baratos onde o dado já é confiável (ex.:
  snapshot recém-produzido internamente não precisa de validação completa —
  validar só na _fronteira_ de entrada não-confiável).
- Avaliar `z.discriminatedUnion` no lugar de `z.union` onde houver campo
  discriminante (evita tentar todos os membros).

**Impacto:** Alto. **Esforço:** Médio. **Risco:** Médio — validar menos pode
deixar passar dado malformado; restringir a fronteiras internas comprovadamente
confiáveis.

**Como medir.** Mesmo bench do P0; observar o delta em `parse/large` **após** o
P0 já ter removido a redação (para atribuir o ganho à validação).

---

## P1 — Prefixing de paths no git status

**Evidência.** `prefix-only (5000 entries)` = **3.4ms**, e domina o pipeline
(`parse+prefix` = 3.75ms; o parse puro de 5k é só ~0.2ms). CoV 9% (confiável).

**Hipótese de causa (verificada).** Em
`git-status/domain/helpers/git-workspace-status.helper.ts`,
`toWorkspaceRelativePath` roda **por entry**: `path.join` + `path.relative` +
três `.replace(/\\/g|/\/+/g|...)`. Para 5000 entradas são 5000 `path.relative`
(que internamente faz split/resolve) + 15000 regex-replaces.

**Proposta.** `workspaceRoot` e `repoRoot` são invariantes no loop. Como
`repoRoot` costuma estar _sob_ `workspaceRoot`, o path relativo de cada entry é
`prefix + entry`, onde `prefix = path.relative(workspaceRoot, repoRoot)` é
calculado **uma vez**. Substituir o `path.relative` por-entry por uma
concatenação de string com o prefixo pré-computado (tratando os poucos casos de
borda: entry com `..`, path fora do repo). Ganho estimado: grande, pois troca
N×`path.relative` por N×concatenação.

**Impacto:** Médio (roda a cada refresh de git em repos grandes/monorepo).
**Esforço:** Baixo. **Risco:** Baixo — comportamento puro, coberto por teste;
adicionar casos de borda ao dataset.

**Como medir.**
```bash
bun run test:bounded -- bun test/performance/micro/git-parsing.bench.ts --update-baseline
# aplicar mudança
bun run test:bounded -- bun test/performance/micro/git-parsing.bench.ts --fail-on-regression
```
Sucesso = `prefix-only (5000)` cai substancialmente sem mudar a saída (validar
com um teste de igualdade de resultado antes/depois).

---

## P2 — Overhead de procedure tRPC

**Evidência.** `/health` HTTP cru = ~9k ops/s (0.10ms); procedures tRPC =
2.2–3k ops/s (0.29–0.42ms) — **3–6× mais caro** por chamada. CoV alto (45–94%),
então tratar como direcional, não preciso.

**Hipótese de causa.** Cada procedure valida input **e** output com Zod, além do
dispatch do nestjs-trpc. Para queries de leitura frequente, a validação de output
pode ser o custo dominante.

**Proposta.** (1) Reduzir CoV primeiro (mais iterações, `--smol`) para ter
número confiável. (2) Avaliar tornar a validação de output opcional/lazy em
procedures de leitura quente. (3) Medir se `superjson`/serialização é fator.

**Impacto:** Médio. **Esforço:** Médio. **Risco:** Médio (afrouxar validação de
output tem implicação de contrato com o cliente).

**Como medir.** `bun test/performance/macro/trpc-procedure.bench.ts` com
`--query-iterations=1000`; comparar contra o baseline `macro-trpc-procedure`.

---

## P2 — Render de listas grandes no cliente

**Evidência.** mount+unmount de 200 linhas `ConvItem` = **34ms p50** (CoV 7%,
confiável); re-render por prop = 2.4ms (reconciliação ~14× mais barata).

**Hipótese de causa.** Custo linear de montar 200 componentes. Em listas reais
maiores (conversas, tasks), 34ms/200 ≈ 0.17ms por linha vira jank perceptível
acima de ~350 linhas (>60ms, além de um frame).

**Proposta.** Virtualização de listas longas (renderizar só o viewport). O
re-render já é barato, então o alvo é o **mount inicial** de listas grandes.

**Impacto:** Médio (percepção de fluidez em sidebars/kanban grandes).
**Esforço:** Médio. **Risco:** Médio (virtualização muda comportamento de scroll
e acessibilidade; validar com o smoke CDP de route-to-paint existente).

**Como medir.** `bun test/performance/client/render.bench.tsx --rows=500`;
comparar mount antes/depois. Complementar com
`test/scripts/workspace-navigation-performance-smoke.mjs` (long tasks/route-to-paint).

---

## P3 — Custo de bootstrap do servidor

**Evidência.** Bootstrap do app in-memory = **~100ms p50** (rssΔ ~20 MiB/boot),
CoV alto entre boots. O app real tem ~45 módulos de domínio.

**Hipótese de causa.** Compilação do módulo Nest + registro de rotas tRPC
(centenas) + init do TypeORM. É custo de _startup_, pago uma vez por processo,
não por request — por isso P3.

**Proposta.** Provavelmente não vale otimizar agora (baixa frequência). Se o
cold start do desktop for uma queixa real de UX, aí investigar lazy-loading de
módulos não-essenciais no boot. Registrar como observação, não ação imediata.

**Impacto:** Médio (só no cold start). **Esforço:** Alto. **Risco:** Alto
(lazy-loading de módulo Nest é intrusivo). **Recomendação:** adiar.

---

## Higiene de medição (pré-requisito para P2/microbenches)

Vários casos têm CoV alto demais para servir de baseline confiável:
`pure-functions/*` (89–800%), parse de git puro em escalas pequenas (60–490%),
e as procedures tRPC (45–94%). Antes de tratá-los como alvos:

1. Aumentar `--iterations` (10k–50k para ops sub-µs).
2. Rodar com GC exposto (`bun --smol`) para reduzir ruído de GC.
3. Fechar apps de fundo; comparar sempre no mesmo host/runtime.
4. Só capturar baseline quando CoV < ~10%.

## Sequência recomendada

1. **P0** (redação fora do parse) — maior ganho, menor esforço. Provar com o
   bench de snapshot + eval de redação.
2. **P1 git prefixing** — ganho claro, risco baixo, isolado.
3. **P1 validação Zod** — depois do P0, para atribuição limpa.
4. Estabilizar medição (higiene) antes de atacar **P2** (tRPC, cliente).
5. **P3** só se cold start virar queixa real.

Cada passo: capturar baseline → mudar → `--fail-on-regression` → confirmar que
os evals determinísticos seguem em 1.0.
