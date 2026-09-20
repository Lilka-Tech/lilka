# Agent composition — fechamento (bloqueado em Jev real)

**Estado em 2026-09-20:** gates determinísticos OK; Jev real **4/4** com `TYPESAFE_API_KEY` (alias de `JEV_API_KEY` no shell); `validation.md` **PASS**; `validate_state.py agent-composition` **exit 0**; commits T1–T7 aplicados.

## Checklist mínimo (usuário)

1. Obter chave TypeSafe / Jev (conta ou provedor no produto).
2. Configurar **uma** das opções:
   - `export TYPESAFE_API_KEY='…'` no shell que roda testes/servidor, **ou**
   - chave persistida no provedor `typesafe` (seed `decision-models.seed.ts`) via UI/DB local.
3. Opcional: `export LILKA_JEV_MODEL=jev-latest` (default do teste).
4. Rodar Jev real:
   ```bash
   cd /Users/caleul/Documents/Work/Projects/lilka
   export LILKA_COMPOSITION_REAL_JEV=1
   bun run test:bounded -- bun test test/integration/server/lilka/composition/real-jev-decisions.integration.test.ts
   ```
   Esperado: **4 pass**, 0 fail (cenários `two-subjects-one-durable`, `brainstorm-not-decision`, `complaint-not-absolute-preference`, `insufficient-and-untrusted`).
5. Confirmar ACP real (já passou neste ambiente):
   ```bash
   export LILKA_COGNITIVE_REAL_ENGINES=1
   bun run test:bounded -- bun test test/integration/server/lilka/composition/real-advisor-acp.integration.test.ts
   ```
6. Gates composition:
   ```bash
   bun run test:bounded -- bun test test/unit/server/lilka/modules/cognitive-runtime test/unit/server/lilka/modules/messages/domain/services/advisor-boundary.test.ts test/unit/server/lilka/modules/agencies/domain/conversation-processing.test.ts
   bun run test:bounded -- bun test test/integration/server/lilka/composition test/integration/server/lilka/agencies/conversation-processing.integration.test.ts test/integration/server/lilka/agencies/conversation-processing-portable.integration.test.ts test/unit/server/lilka/modules/projects
   ```
7. Re-verificar: reescrever `validation.md` → **PASS** (21 AC com `file:line`, incluindo saída Jev real), marcar T1–T7 em `tasks.md`, atualizar traceability em `spec.md`.
8. `python3 .cursor/skills/tlc-spec-driven/scripts/validate_state.py agent-composition --root "$(git rev-parse --show-toplevel)"` → **exit 0**.
9. Commits atômicos (abaixo), **somente** após passo 8. Não commitar com veredito FAIL.

### Onde a chave **não** foi encontrada (2026-09-20, re-verificação)

| Fonte | Resultado |
| --- | --- |
| Shell da sessão | `TYPESAFE_API_KEY` unset |
| `src/infrastructure/env/.env` | sem `TYPESAFE_API_KEY` (outras chaves de LLM/billing locais) |
| `src/infrastructure/env/.env.example` | sem variável TypeSafe/Jev documentada |
| Raiz do repo `.env` | contém **`JEV_API_KEY`** (nome diferente; **não** é lido pelo servidor em `start:dev`) — adicionar `TYPESAFE_API_KEY=…` ou exportar no shell antes dos testes |
| `.env.local`, `src/client/lilka/.env.local` | inexistentes |
| Diretórios pai (`Projects/`, `Work/`) | sem `.env*` |
| `rg TYPESAFE\|typesafe\|JEV_API` no repo | referências só em código/docs/testes; nenhum `TYPESAFE_API_KEY=` versionado |
| macOS Keychain (`-s typesafe`, `-s TYPESAFE_API_KEY`, `-l typesafe`) | item não encontrado |
| Docs do repo | convenção em `docs/agent-composition.md`; sem Keychain doc |

### Onde colocar a chave (dev e testes)

O Lilka **não** carrega automaticamente o `.env` na raiz do repositório. O bootstrap de desenvolvimento passa `--env-file` explicitamente:

| Contexto | Arquivo lido | Referência |
| --- | --- | --- |
| `bun run start:dev`, `start:prd`, `start:remote-api`, `db:bootstrap`, `db:migrate`, `generate` | `src/infrastructure/env/.env` | `package.json` scripts (`start:dev` usa `bun --env-file=src/infrastructure/env/.env run … src/server/lilka/main.ts`) |
| `bun run test:bounded -- bun test …` | **Herda o ambiente do shell** (`test/scripts/run-bounded-command.mjs` → `createTestRuntimeEnvironment()` copia `process.env`; não lê `.env` sozinho) | exportar `TYPESAFE_API_KEY` (e `LILKA_COMPOSITION_REAL_JEV=1`) no mesmo terminal antes do Jev real |
| Provedor persistido (alternativa) | API key no registro `typesafe` / modelo Jev no SQLite local | seed `decision-models.seed.ts`; resolvido em runtime via `decision-model-registry.service.ts` + fallback `process.env.TYPESAFE_API_KEY` |

**Ação mínima para desbloquear Jev real:** adicionar uma linha `TYPESAFE_API_KEY=…` em `src/infrastructure/env/.env` **ou** `export TYPESAFE_API_KEY=…` no shell que roda o integration test (não commitar segredos).

### Working tree (composition, 2026-09-20)

- **26** paths no `git status` alinhados a composition / conversation-processing / advisor-boundary (23 untracked + 3 modified neste filtro).
- **272** paths no total no working tree (206 modified tracked + 83 untracked).
- **Nenhum commit novo** nesta sessão de fechamento enquanto `validation.md` permanece FAIL.

## Plano de commits atômicos (escopo composition)

Executar na ordem após Jev PASS + `validate_state` exit 0. Usar `python3 .cursor/skills/tlc-spec-driven/scripts/check_commit.py --message "…"` antes de cada commit.

| Task | Mensagem sugerida (Conventional Commits) | Paths principais |
| --- | --- | --- |
| T1 | `feat(composition): composition authority and operational contract` | `src/server/lilka/cognitive-runtime/domain/services/{legacy-composition,operational-decision-result,cognitive-policy,decision-orchestrator,runtime-state-builder}.ts`, `decision.types.ts`, `jev-decision-model.adapter.ts`, seeds/migrations cognitive-policy, `test/.../composition-authority.test.ts`, `cognitive-policy-persistence.integration.test.ts`, `operational-result*` client/server |
| T2 | `feat(composition): bounded advisor bindings and ACP denial` | `advisor-boundary.ts`, `advisor-executor.adapter.ts`, `acp-stream.adapter.ts`, advisor tests, `test/integration/server/lilka/composition/real-advisor-acp.integration.test.ts` |
| T3 | `feat(composition): conversation processing agency and routes` | `src/server/lilka/agencies/**/conversation-processing*`, tools, router, service, domain, agency entity/dto/use-cases, `conversation-processing.integration.test.ts`, portable, domain unit tests |
| T4 | `feat(composition): version-checked improvement proposals from processing` | `improvements/**` (proposal applier, memory target, migrations), `memory-proposals-real.integration.test.ts`, versioned-proposals tests |
| T5 | `feat(composition): editors and chat surfaces for composition` | workshop/console/chat client files listed in staging, DOM/e2e composition editor tests, i18n |
| T6 | `feat(composition): editable composition seeds and installer` | `agent-composition-seed.service.ts`, `CompositionSeedInstaller.tsx`, `composition-seeds.*.test.ts`, system-agencies seed |
| T7 | `test(composition): real-engine evidence and regression gates` | `real-jev-decisions.integration.test.ts`, `.specs/features/agent-composition/validation.md` (PASS), `tasks.md` checkboxes, `spec.md`, evidence md/json, `docs/agent-composition.md` |

**Staging helper (não executar commit até PASS):**

```bash
# Exemplo T1 — ajustar lista após `git status` final
git add <paths T1>
git commit -m "$(cat <<'EOF'
feat(composition): composition authority and operational contract

EOF
)"
```

Lista completa de paths candidatos no working tree (2026-09-20): ver saída de `git diff --name-only` + untracked filtrada por composition/conversation-processing no relatório do agente de fechamento.

## Gates registrados (sem Jev opt-in)

| Gate | Resultado |
| --- | --- |
| Quick | 382 pass, 0 fail |
| Full | 156 pass, 8 skip, 0 fail |
| `validate_state.py agent-composition` | exit **1**, verdict **FAIL** |
