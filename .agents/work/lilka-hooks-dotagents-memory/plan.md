# Plano de Execução — Hookpack `lilka-hooks` (Memória `.agents` / `dotagents`)

Baseado em [profiling.md](./profiling.md) e nas decisões arquiteturais alinhadas:
- **D1:** Usar `.agents/memory/` conforme o spec e proteger essa árvore contra a renomeação automática `.agents/memory/` → `.agents/memories/` de `migrateDotAgentsPluralDirs`.
- **D2:** Vincular `lilka-hooks` ao `lilkagent` (global e projeto) e suprimir hooks SQLite legados de memória/chronicles (`project-chronicles`, `memory-extraction`, `agents-md`) e o runtime paralelo `DotAgentsMemoryHookRuntime` quando `lilka-hooks` estiver ativo.
- **D3:** Usar `ctx.supportModel ?? ctx.model` nos hooks `async` de extração de `facts/*.txt` e consolidação, com fallback determinístico quando nenhum modelo estiver disponível — sem criar agentes ocultos.
- **D4:** Expor `import-memory` sob demanda via módulo compartilhado + script executável + endpoint tRPC + tool sob demanda do `lilkagent` (sem hook de build).

---

## Arquitetura do Hookpack `lilka-hooks`

Armazenado no formato nativo do Lilka em `~/.agents/hooks/lilka-hooks/` (semeado no bootstrap e clonado para `{projeto}/.agents/hooks/lilka-hooks/` via `cloneGlobalHooksDirectory`), sem `pack.json` nem novo manifesto:

```text
.agents/hooks/lilka-hooks/
├── index.ts                      # export default defineHookPack({ name: 'lilka-hooks', hooks: [...] })
├── session_context_injection.ts  # user_message_before — injeção hierárquica + catálogo de skills
├── pre_tool_memory_guard.ts      # tool_calling_before — globs/triggers + enforcement work/{slug}/
├── compact_reset_cache.ts        # context_compression_after — invalida cache de leituras da sessão
├── extract_facts.ts              # agent_message_after (async: true) — extração esparsa + deduplicação
├── extract_tool_facts.ts         # tool_calling_after (async: true) — extração esparsa de descobertas em tools
├── update_work_history.ts        # agent_message_after (async: true) — atualiza work/history.md com teto X
├── consolidate_memory.ts         # session_end (async: true) — consolidação cirúrgica + BRIEF.md + checkpoint
└── _*.ts                         # módulos auxiliares privados (ignorados como hooks, copiados no clone)
    ├── _scopes.ts                # resolução Subprojeto > Projeto > Usuário, nome do usuário, config
    ├── _frontmatter.ts           # parser YAML frontmatter + matcher de globs/triggers
    ├── _search.ts                # busca textual determinística via rg (com fallback FS)
    ├── _session-cache.ts         # cache em memória de arquivos injetados por sessão
    ├── _facts.ts                 # leitura/escrita TXT puro, deduplicação contra memória + skills
    ├── _work-history.ts          # atualização e truncamento FIFO por teto X em bytes
    ├── _consolidation.ts         # checkpoint # consolidated-until: HH:MM, Entity-Event, Axiomas, BRIEF.md
    └── _import-memory.ts         # importação sob demanda de memórias externas (CLAUDE.md, AGENTS.md, .mdc, GEMINI.md)
```

> Os módulos fonte do pack ficam em `src/server/lilka/hooks/outbound/packs/lilka-hooks/` como strings/módulos empacotáveis (compatíveis com `build:desktop-runtime` e `build:cli-runtime`), sem comentários inline.

---

## Fase 1 — Extensões Mínimas no SDK, Contratos e Runtime Nativo

**Objetivo:** fechar as lacunas identificadas no profiling sem reescrever o sistema de hooks existente.

### Alterações
1. **SDK de hooks e contexto (`src/shared/dotagents-sdk/`):**
   - `define-hook.ts`:
     - Adicionar `async?: boolean` em `DotAgentsHookSpec`, `DotAgentsHookExtendOverrides` e `DefinedHook` (default `false`).
     - Permitir `appendContext?: readonly DotAgentsContextAppendEffect[]` no retorno de `tool_calling_before`.
     - Adicionar campos opcionais de turno no payload de `agent_message_after` e `session_end` (`userPrompt?: string`, `assistantText?: string`, `toolEvents?: readonly { toolName: string; summary: string }[]`).
   - `context.types.ts`:
     - Adicionar `subprojects?: readonly { name: string; path: string; root: string }[]` em `DotAgentsWorkspace`.
     - Adicionar `userName?: string | null` em `DotAgentsSession`.
2. **Contratos de efeitos (`src/server/shared/hooks/hook-contracts.ts`):**
   - Adicionar `'context.append'` em `EFFECTS_BY_EVENT.tool_calling_before`.
3. **Anti-recursão e coexistência limpa (`scoped-lifecycle-sink.ts` e `dotagents-ts-hook-executor.service.ts`):**
   - Em `ScopedLifecycleSink.executeCaptured()` e `DotAgentsTsHookExecutorService.executeForEvent()`: encerrar imediatamente se `process.env.LILKA_INTERNAL === '1' || process.env.DOTAGENTS_INTERNAL === '1'`.
   - Em `DotAgentsTsHookExecutorService`:
     - Suportar `hook.async === true`: disparar execução não-bloqueante em background, com captura segura de erros e fila rastreável (`waitForPendingAsyncHooks()`) para determinismo em testes e shutdown.
     - Enriquecer o payload de `agent_message_after` e `session_end` com a última troca (`userPrompt` / `assistantText`) quando disponível em `state` ou no repositório de mensagens da `conversationId`.
   - Em `ScopedLifecycleSink`: quando o agente ativo possuir `hook_pack: lilka-hooks`, não executar o runtime legado `DotAgentsMemoryHookRuntime` nem os hooks SQLite legados de memória/chronicles (`lilkagent-memory-extraction-project-v2`, `lilkagent-memory-extraction-user-v2`, `lilkagent-chronicles-retrieval-default`, `lilkagent-instructions-default`).
4. **Entrega de `appendContext` em `tool_calling_before`:**
   - Em `tool-set-builder.adapter.ts` e `acp-workspace-bridge.ts`: quando `tool_calling_before` retornar `dotAgentsAppendedContext`, anexar esse contexto injetado ao resultado da ferramenta retornado ao agente (sem bloquear a execução da tool).
5. **Contexto de subprojetos, usuário e compactação:**
   - Em `dotagents-runtime-context.factory.ts`: popular `workspace.subprojects` (a partir de `ProjectEntity.subprojects`) e `session.userName` (primeiro nome via `UserSettingsEntity` / `resolveAuthorIdentity`).
   - Em `mid-generation-compaction.service.ts`: propagar `conversationId` e `agentId` no evento `context_compression_after`.
6. **Proteção contra renomeação automática de `.agents/memory/`:**
   - Em `src/server/shared/dotagents/dotagents-plural-migration.ts`: antes de migrar `memory -> memories`, detectar se `.agents/memory/` contém artefatos do padrão `lilka-hooks` (`BRIEF.md`, `facts/*.txt`, `work/history.md`, ou marcador estrutural `.agents/memory/domains/` com arquivos `.md` de evento com frontmatter). Se sim, preservar `.agents/memory/` intocado (sem quebrar os testes existentes de migração de `memory.md` / `facts/*.md`).
7. **Preservação de `hook_pack` na projeção de projetos:**
   - Em `src/server/shared/portable/portable-resource.schemas.ts`, `portable-resource.codecs.ts` e `portable-configuration-projection.service.ts`: parsear e serializar `hook_pack` e `support_model` em `agent.md` para nunca perder o vínculo `hook_pack: lilka-hooks` ao sincronizar projetos.

### Critérios de validação da Fase 1
- `bun run typecheck` sem erros.
- Testes existentes `dotagents-ts-hooks.integration.test.ts`, `harness-hooks-enforcement.test.ts`, `dotagents-plural-migration.test.ts` e `memory-runtime-and-storage.test.ts` 100% verdes.

---

## Fase 2 — Biblioteca Core Determinística do Padrão `.agents/memory/`

**Objetivo:** implementar os módulos compartilhados (`_*.ts`) que garantem exatamente a estrutura de diretórios, formatos de arquivo e regras do spec.

### Escopos, precedência e busca textual
1. **`_scopes.ts`:**
   - Resolve a pilha de escopos `{ scope: 'subproject' | 'project' | 'user', agentsRoot: string, memoryRoot: string, skillsRoot: string }` na ordem técnica `Subprojeto > Projeto > Usuário`.
   - Detecta subprojetos tanto via `ctx.workspace.subprojects` quanto caminhando diretórios ancestrais de `cwd` / `targetPath` até `projectRoot` em busca de `.agents/`.
   - Lê configuração opcional do escopo (`.agents/memory/config.yaml` ou `.agents/config.yaml`) para `work.enforce_artifacts` (default `false`) e `work.history_max_bytes` (default `32768`).
   - Resolve o primeiro nome sanitizado do usuário (`userName` → slug minúsculo para `YYYY-MM-DD-{usuario}.txt`).
2. **`_frontmatter.ts`:**
   - Parseia frontmatter YAML (`description`, `globs`, `triggers`, `requires`) em `domains/{entidade}/overview.md`, `domains/{entidade}/{evento}.md` e `skills/{nome}/SKILL.md`.
   - Avalia `globs` (reutilizando a semântica de `matchesDotAgentsGlob`) e `triggers` (substring/case-insensitive contra caminho, comando, endpoint, fila ou código de erro) dentro do hook — nunca delegando triagem de frontmatter ao agente.
   - Entrega o corpo Markdown limpo (sem frontmatter) na injeção.
3. **`_search.ts`:**
   - Executa busca textual determinística via `rg` (`--no-heading`, `--with-filename`, `--color never`, `-i`, `-F` / termos normalizados) com fallback determinístico em memória via `readdir`/`readFile` caso `rg` não esteja presente no ambiente. Zero embeddings, zero banco vetorial.
4. **`_session-cache.ts`:**
   - Cache em memória por `sessionKey` (`conversationId ?? runId ?? 'default'`) armazenando os caminhos já injetados na sessão, com método `clear(sessionKey)` invocado pelo hook de `Compact`.

### Formatos exatos de escrita e leitura
5. **`_facts.ts`:**
   - Formato puro TXT append-only em `.agents/memory/facts/`:
     - Escopo Usuário (`~/.agents/`): `YYYY-MM-DD.txt`.
     - Escopo Projeto/Subprojeto: `YYYY-MM-DD-{usuario}.txt`.
   - Linha exata: `[HH:MM] <fato conciso com motivo técnico>`. Sem YAML, sem frontmatter, sem JSON.
   - Checkpoint de consolidação: `# consolidated-until: HH:MM` gravado na última linha processada.
   - **Deduplicação obrigatória antes de escrever:** verifica toda a memória (`agents.md`, `memory/BRIEF.md`, `memory/domains/`, `memory/facts/`, `memory/work/`) e também `.agents/skills/` nos escopos aplicáveis via `_search.ts` + comparação normalizada de tokens significativos, evitando duplicar fatos conhecidos ou instruções já existentes em skills.
   - **Roteamento exclusivo:** cada fato é classificado em exatamente um escopo (`user` para preferências/estilo pessoal; `subproject` quando específico do subprojeto; `project` para decisões técnicas/domínio do projeto) e gravado em um único arquivo `.txt`.
6. **`_work-history.ts`:**
   - Atualiza `memory/work/history.md` (no escopo ativo e também em `~/.agents/memory/work/history.md`) no fechamento de cada turno, independentemente de mudanças em `memory/work/{slug}/`.
   - Aplica limite máximo de tamanho `X` em bytes (`work.history_max_bytes`), descartando/truncando as entradas mais antigas (FIFO) ao atingir o teto.
7. **`_consolidation.ts`:**
   - Lê somente linhas novas após o último `# consolidated-until: HH:MM` em cada `memory/facts/*.txt`.
   - Classifica cada fato via `ctx.supportModel ?? ctx.model` (com fallback determinístico quando indisponível) em `DESCARTAR`, `BEHAVIOR`, `SKILL` ou `DOMAIN`.
   - **Atualização cirúrgica** (lendo apenas arquivos afetados):
     - `BEHAVIOR` → `agents.md` (substituindo regra obsoleta quando houver conflito).
     - `SKILL` → `skills/{nome}/SKILL.md` preservando frontmatter (`description`, `globs`, `triggers`, `requires`) e seções `Como Avaliar`, `Como Fazer`, `Validações`, `Gotchas`.
     - `DOMAIN` → `memory/domains/{entidade}/{evento}.md` em Markdown normal em linguagem de negócio (sem nomes de tabela/coluna), mantendo frontmatter (`globs`, `triggers`), seções `O que é e Gatilho`, `Fluxo e Conexões`, `Integrações e Limites` e `Axiomas` (`- **[AXI-XX] Título:** ...`). Atualiza `memory/domains/{entidade}/overview.md` (modelagem Entity-Event, invariantes e índice superficial de 1–2 linhas por evento) **apenas** quando houver impacto estrutural relevante.
   - **Regenera `memory/BRIEF.md`:** resumo vivo enxuto; inclui apontamentos para arquivos apenas quando recorrentes/muito usados.
   - Atualiza `# consolidated-until: HH:MM` no arquivo `.txt` processado. Nunca cria `chronicles/`, `entity.md` nem `events.jsonl`.

### Critérios de validação da Fase 2
- Testes unitários validando parsing/escrita de todos os formatos exatos, ausência de `chronicles/`/`entity.md`/`events.jsonl`, deduplicação contra memória e `skills/`, truncamento FIFO por bytes e checkpoint `# consolidated-until: HH:MM`.

---

## Fase 3 — Hooks Explícitos do `lilka-hooks`, Registro Nativo e Associação ao `lilkagent`

**Objetivo:** montar o hookpack `lilka-hooks` com todos os 6 fluxos do ciclo de vida, semeá-lo no formato nativo do Lilka e vinculá-lo ao `lilkagent`.

### Hooks do pack `lilka-hooks`
1. **`session_context_injection.ts` (`user_message_before`):**
   - Short-circuit se `LILKA_INTERNAL === '1'`.
   - Resolve `Subprojeto > Projeto > Usuário`.
   - Injeta no contexto (com cabeçalho explícito de precedência: regras técnicas `Subprojeto > Projeto > Usuário`; estilo pessoal e comunicação `Usuário`, salvo convenção explícita do repositório):
     - `agents.md` de todos os escopos aplicáveis;
     - `memory/BRIEF.md`;
     - `memory/domains/overview.md`;
     - catálogo enxuto (`name` + `description`) das skills ativas em `.agents/skills/*/SKILL.md`.
   - Marca arquivos injetados no `_session-cache.ts` para não duplicar em turnos subsequentes da mesma sessão até ocorrer `Compact`.
2. **`pre_tool_memory_guard.ts` (`tool_calling_before`):**
   - Short-circuit se `LILKA_INTERNAL === '1'`.
   - Extrai alvo de caminho/trigger de `event.toolInput` (`path`, `file_path`, `filePath`, `target`, `command`, `url`, `query`).
   - Cruza `globs` e `triggers` dos frontmatters na ordem `Subprojeto > Projeto > Usuário` (`domains/{entidade}/overview.md`, `domains/{entidade}/{evento}.md`, `skills/{nome}/SKILL.md`).
   - Para arquivos ainda não presentes no `_session-cache.ts`, injeta o corpo Markdown via `appendContext` (`section: 'memory'`) e registra a leitura no cache.
   - Para ferramentas de edição de código (`file_write`, `file_replace_text`, `file_edit_range`, `edit_file`, `write_file`, `multi_edit`, `file_delete`): se `work.enforce_artifacts` estiver explicitamente `true` na config efetiva do escopo, exige demanda ativa em `memory/work/{slug}/` com `investigation.md`, `direction.md` e `tasks.md` preenchidos; caso contrário retorna `{ block: { reason: '...' } }`.
3. **`compact_reset_cache.ts` (`context_compression_after`):**
   - Limpa o cache da sessão em `_session-cache.ts`, forçando nova injeção defensiva na próxima mensagem e próxima chamada de ferramenta.
4. **`extract_facts.ts` (`agent_message_after`, `async: true`) e `extract_tool_facts.ts` (`tool_calling_after`, `async: true`):**
   - Short-circuit se `LILKA_INTERNAL === '1'`.
   - Executa extração esparsa apenas quando há sinal novo (decisões, preferências, correções técnicas ou descobertas de contrato/erro), aplica deduplicação contra memória + `skills/` e grava via roteamento exclusivo em `memory/facts/YYYY-MM-DD*.txt`.
5. **`update_work_history.ts` (`agent_message_after`, `async: true`):**
   - Short-circuit se `LILKA_INTERNAL === '1'`.
   - Atualiza `memory/work/history.md` (escopo ativo + `~/.agents/memory/work/history.md`) respeitando teto `X` em bytes.
6. **`consolidate_memory.ts` (`session_end`, `async: true`):**
   - Short-circuit se `LILKA_INTERNAL === '1'`.
   - Executa consolidação com checkpoint `# consolidated-until: HH:MM`, atualizações cirúrgicas em `agents.md`, `skills/`, `domains/{entidade}/{evento}.md` (com `[AXI-XX]`) e `overview.md` (só quando estrutural), e regenera `memory/BRIEF.md`.

### Registro nativo e vínculo ao `lilkagent`
7. **`DotAgentsHooksSeed` (`src/server/lilka/hooks/outbound/migration/dotagents-hooks.seed.ts`):**
   - Semear `lilka-hooks` em `~/.agents/hooks/lilka-hooks/` usando `DotAgentsHookLoaderService` (`createHookPack`, `savePackHookSource`, e gravação atômica dos helpers `_*` + `index.ts`), mantendo compatibilidade com `default-safety`.
   - Adicionar `lilka-hooks` em `OFFICIAL_HOOK_PACKS` (`official-hook-packs.catalog.ts`) para instalação/inspeção nativa pela UI/API.
8. **Associação ao `lilkagent`:**
   - `GlobalDefaultAgentSeed`: vincular `hook_pack: lilka-hooks` no `~/.agents/agents/lilkagent/AGENT.md` (migrando de vazio ou `default-safety` default para `lilka-hooks`, respeitando packs customizados pelo usuário).
   - `ProjectLilkagentSeedService`: garantir `hook_pack: lilka-hooks` no `lilkagent` de projeto quando o arquivo `AGENT.md`/`agent.md` existir (e clonar `lilka-hooks` se ausente em `{project}/.agents/hooks/`).
   - `DotAgentsHookLoaderService`: suportar `savePackHelperSource` (ou gravação de arquivos `_*.ts` dentro do pack) na instalação de packs oficiais (`installOfficialHookPack`).

### Critérios de validação da Fase 3
- `DotAgentsHookLoaderService.listPacks()` descobre `lilka-hooks` com todos os seus hooks carregados via Bun resolver sem erros.
- `DotAgentsHookLoaderService.resolveHooksForAgentEvent()` resolve os hooks do `lilka-hooks` para `lilkagent` em todos os eventos configurados.
- `DotAgentsTsHookExecutorService.executeForEvent()` executa hooks síncronos e `async` corretamente.

---

## Fase 4 — Ação Sob Demanda `import-memory` (Sem Hook de Build)

**Objetivo:** fornecer importação explícita e sob demanda de memórias externas de outros agentes/harnesses.

### Implementação
1. **Módulo determinístico compartilhado (`_import-memory.ts` + reuso no servidor):**
   - Descobre fontes externas no projeto e/ou escopo usuário: `CLAUDE.md`, `.claude/CLAUDE.md`, `AGENTS.md`, `AGENTS.override.md`, `.cursor/rules/*.mdc`, `GEMINI.md`, `.github/copilot-instructions.md` e diretórios de memória de outros agentes (ex.: `.claude/memory/`, `.cursor/memory/`).
   - Distribui com deduplicação:
     - Regras, convenções e preferências → `.agents/agents.md`.
     - Resumo objetivo do projeto/escopo → `.agents/memory/BRIEF.md`.
     - Memórias específicas de outros agentes / históricos importados → `.agents/memory/work/` (nunca `chronicles/`).
   - Retorna relatório estruturado (`importedFiles`, `updatedTargets`, `skippedDuplicates`).
2. **Superfícies acionáveis sob demanda (D4):**
   - **Script executável:** `scripts/import-memory.ts` (invocável via `bun run scripts/import-memory.ts --root <dir> [--scope project|user]`).
   - **CLI:** subcomando `lilka import-memory` em `src/cli/`.
   - **Endpoint tRPC:** mutation `importExternalMemories` em `MemoryRouter` (`src/server/lilka/memories/inbound/routers/memory.router.ts`) + regeneração tRPC (`bun run generate`).
   - **Tool sob demanda do `lilkagent`:** `import_memory` registrada no catálogo de ferramentas (`dotagents-script-tools.seed.ts` + `DotAgentsCapabilityService`).

### Critérios de validação da Fase 4
- Importação de fixture contendo `CLAUDE.md`, `AGENTS.md`, `.cursor/rules/style.mdc`, `GEMINI.md` e memória externa produz `BRIEF.md`, `agents.md` e `memory/work/*` sem criar `chronicles/` e é idempotente em segunda execução.

---

## Fase 5 — Suíte de Testes e Verificação Completa

**Objetivo:** cobrir integralmente todos os entregáveis e garantir regressão zero.

### Novos testes (unitários + integração via `DotAgentsHookLoaderService` e `DotAgentsTsHookExecutorService`)
Criar `test/integration/server/lilka/hooks/lilka-hooks-memory.integration.test.ts` (e unitários focados em `test/unit/server/lilka/modules/hooks/lilka-hooks-memory.test.ts`) cobrindo:
1. **Precedência de escopos:** `Subprojeto > Projeto > Usuário` para regras técnicas/domínio; `Usuário` para estilo pessoal e comunicação (com override quando houver convenção explícita no repositório).
2. **Injeção via frontmatter (`globs`, `triggers`, `description`):**
   - `SessionStart` (`user_message_before`) injeta `agents.md` (com cabeçalho de precedência), `BRIEF.md`, `domains/overview.md` e catálogo de skills.
   - `PreToolUse` (`tool_calling_before`) cruza `globs`/`triggers` em `Subprojeto > Projeto > Usuário`, injeta apenas arquivos não lidos na sessão sem exigir triagem manual do agente, e não reinjeta arquivo já lido.
   - `Compact` (`context_compression_after`) limpa o cache de leituras e força nova injeção defensiva na próxima operação.
   - Enforcement condicional de `memory/work/{slug}/`: bloqueia edição de código quando habilitado sem `investigation.md`/`direction.md`/`tasks.md` preenchidos, permite quando preenchidos e não bloqueia quando desabilitado.
3. **Extração esparsa e deduplicação de `facts/*.txt`:**
   - Formato TXT puro append-only (`[HH:MM] ...`, sem YAML/frontmatter/JSON).
   - Roteamento exclusivo: `YYYY-MM-DD.txt` em `~/.agents/memory/facts/` e `YYYY-MM-DD-{usuario}.txt` em projeto/subprojeto.
   - Deduplicação obrigatória contra `agents.md`, `BRIEF.md`, `domains/`, `facts/`, `work/` e `.agents/skills/`.
4. **Atualização e truncamento de `work/history.md`:**
   - Atualizado ao final de cada turno no escopo ativo e em `~/.agents/memory/work/history.md`, independente de alterações em `work/{slug}/`.
   - Respeita limite máximo de tamanho `X`, descartando/truncando as entradas mais antigas.
5. **Consolidação com checkpoint no fim da sessão:**
   - Lê apenas novas linhas após `# consolidated-until: HH:MM`.
   - Roteia `DESCARTAR`, `BEHAVIOR` → `agents.md` (sobrescrevendo regra obsoleta), `SKILL` → `skills/`, `DOMAIN` → `domains/{entidade}/{evento}.md` (Markdown normal com `[AXI-XX]`) e `overview.md` somente em impacto estrutural.
   - Regenera `BRIEF.md` curto (com ponteiros apenas para itens recorrentes).
   - Atualiza `# consolidated-until: HH:MM` e garante zero `chronicles/`, `entity.md` ou `events.jsonl`.
6. **Flag anti-recursão (`LILKA_INTERNAL=1`):**
   - Todos os hooks do `lilka-hooks`, `ScopedLifecycleSink` e `DotAgentsTsHookExecutorService` encerram imediatamente sem efeitos colaterais quando `LILKA_INTERNAL=1`.
7. **Importação sob demanda (`import-memory`):**
   - Importa `CLAUDE.md`, `AGENTS.md`, `.cursor/rules/*.mdc` e `GEMINI.md`, distribuindo em `BRIEF.md`, `agents.md` e `work/`.
8. **Registro nativo e associação ao `lilkagent`:**
   - Seed e descoberta de `lilka-hooks` pelo `DotAgentsHookLoaderService`, preservação de `hook_pack: lilka-hooks` no `PortableAgentCodec`, execução `async` não-bloqueante e supressão de hooks legados redundantes.

### Portões de qualidade finais
- `rtk bun --config=src/infrastructure/repo/configs/bunfig.toml test test/integration/server/lilka/hooks/lilka-hooks-memory.integration.test.ts test/unit/server/lilka/modules/hooks/lilka-hooks-memory.test.ts`
- Regressão nas suítes de hooks, memória, migração plural e projeção portátil.
- `rtk bun run generate` (para atualizar artefatos tRPC se houver nova mutation).
- `rtk bun run typecheck` e `rtk bun run lint`.
