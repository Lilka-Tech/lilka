# Findings: Subsistema de Evals no `lilka-hooks`

## Entrega Implementada

O subsistema de evals foi integrado ao hookpack nativo `lilka-hooks` (associado por padrão ao `lilkagent` global e de projeto), mantendo a filosofia enxuta de texto puro append-only sem `improvements.md`, sem arquivos JSON e sem agentes ocultos paralelos.

### 1. Contratos de Runtime e Host Capability
- **Turnos retroativos (`define-hook.ts` & `dotagents-ts-hook-executor.service.ts`):** `agent_message_after` e `session_end` agora recebem `previousUserPrompt` e `previousAssistantText` extraídos das mensagens recentes da conversa (além de fallback por sessão em memória), permitindo avaliar retroativamente `(turno_anterior, resposta_anterior, reação_atual)` sem expor o histórico completo da conversa.
- **Deduplicação nativa com `improvements` (`host-capabilities.types.ts` & `dotagents-capability.service.ts`):** tipada `DotAgentsImprovementsCapability` e adicionado `ctx.host.improvements.list(...)` ao lado de `propose(...)` para consultar propostas já abertas no Lilka antes de propor novas melhorias.
- **Supressão de agente oculto legado (`scoped-lifecycle-sink.ts`):** quando `lilka-hooks` está ativo, `isSupersededByLilkaHooks` suprime também as ações legadas do `IMPROVEMENT_MANAGER_AGENT_ID` em `session_end`, garantindo que toda consolidação rode apenas no hook explícito `consolidate_evals`.
- **Sync de helpers (`dotagents-hook-loader.service.ts`):** `syncOfficialHookPack` atualiza helpers internos (`_*.ts`) ao instalar novos hooks oficiais em packs já existentes, preservando hooks customizados pelo usuário.

### 2. Hooks e Helpers no `lilka-hooks`
- **Escopos e arquivos (`helpers-core.data.ts`):** adicionado `evalsRoot` (`Subprojeto > Projeto > Usuário`), `evalFilePathForScope` (`~/.agents/evals/YYYY-MM-DD.txt` para usuário e `.agents/evals/YYYY-MM-DD-{usuario}.txt` para projeto/subprojeto) e leitura opcional de `eval_model_preference: auto|support|decisions|agent` em `config.yaml`.
- **Avaliador e consolidador (`helpers-evals.data.ts` & `hooks.data.ts`):**
  - `capture_eval_signal` (`agent_message_after`, `async: true`, sem capability `improvements`): avalia o par retroativo em contexto isolado com rubrica anti-viés (anti-bajulação, anti-autoavaliação, ceticismo sobre atribuição de causa e descarte de ironia/ruído) sob `LILKA_INTERNAL=1`, respeitando `ctx.decisions`, `ctx.supportModel` ou fallback para `ctx.model`, gravando apenas linhas no formato `[HH:MM] POSITIVE|NEGATIVE|CORRECTION | eixo:prompt|memoria|skill|tool|hook|ambiguidade | <resumo e evidência>`.
  - `consolidate_evals` (`session_end`, `async: true`, `capabilities: ['improvements']`): lê linhas após `# consolidated-until: HH:MM`, descarta elogios isolados/ruído, deduplica contra memória (`agents.md`, `BRIEF.md`, `domains/`, `facts/`, `work/`), `skills/` e `improvements.list()`, julga em contexto isolado sob `LILKA_INTERNAL=1`, chama `ctx.host.improvements.propose(...)` com `requiresReview: true` apenas para candidatos válidos e grava o novo checkpoint `# consolidated-until: HH:MM`.

## Validação
- `test/integration/server/lilka/hooks/lilka-hooks-evals.integration.test.ts` (roteamento por escopo, formato TXT sem JSON/`improvements.md`, contexto isolado + seleção de modelo + `LILKA_INTERNAL=1`, não-chamada de `improvements` durante o turno, deduplicação contra memória/skills/proposals abertas, chamada de `improvements.propose` apenas em `session_end` e avanço de checkpoint).
- Regressão: `lilka-hooks-memory.integration.test.ts`, `agent-model-slots-and-s1-hooks.integration.test.ts`, `dotagents-ts-hooks.integration.test.ts`, `dotagents-workspace-smoke.integration.test.ts`, `improvement-proposal-dotagents.integration.test.ts`, `test/unit/server/shared/dotagents/` e `test/unit/server/shared/portable/`.
- Gates: `biome check` (0 erros) e `tsc --noEmit` (0 erros).
