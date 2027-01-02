# Plano de Execução — Sistema de Memória, Skills e Hooks (`.agents/` e `~/.agents/`)

Baseado em [profiling.md](./profiling.md) e nas decisões alinhadas com o usuário.

## Objetivo

Implementar o sistema completo de memória, skills e hooks em `.agents/` (subprojeto/projeto) e `~/.agents/` (usuário), controlado pelos hooks do pack oficial `lilka-hooks` e suportado pelo runtime nativo do Lilka (evolução v0 limpa, sem leitura de fallback para layouts anteriores).

---

## Arquitetura Alvo

### 1. Layout Canônico por Escopo (`Subprojeto > Projeto > Usuário`)

```text
{scopeRoot}/                       # ~/.agents/ | {project}/.agents/ | {subproject}/.agents/
├── .gitignore                     # gerenciado pelos hooks (garante .env e skills/*/.env)
├── agents.md                      # 100% controlado pelo usuário (hooks apenas leem e injetam)
├── facts/
│   └── YYYY-MM-DD[-{usuario}].md  # append-only, checkpoint <!-- consolidated-until: HH:MM:SS -->, retenção segura
├── memories/
│   ├── config.yaml                # política de consolidação/retenção do escopo (opcional)
│   ├── brief.md                   # automático (gerado/mantido pelo Consolidador)
│   ├── domains/
│   │   ├── overview.md            # índice geral de domínios do escopo
│   │   └── {entidade}/
│   │       ├── overview.md        # frontmatter globs/triggers + invariantes da entidade
│   │       └── {evento}.md        # frontmatter globs/triggers + axiomas [AXI-XX]
│   └── work/
│       ├── overview.md            # índice vivo da memória de trabalho consolidada
│       └── {trabalho-da-sessao}.md# memória de trabalho consolidada por sessão/demanda
└── skills/
    └── {nome}/
        ├── SKILL.md               # frontmatter name/description/globs/triggers/requires
        ├── scenarios/             # cenários e casos de uso da skill
        ├── scripts/               # scripts executáveis da skill
        ├── .env.example           # contrato de variáveis (versionado)
        └── .env                   # segredos locais (gitignored)
```

- **Precedência explícita injetada no contexto:**
  - Regras técnicas, arquitetura, domínio e código: `Subprojeto > Projeto > Usuário`.
  - Estilo pessoal e comunicação: `Usuário` (`~/.agents/agents.md`), salvo convenção explícita do repositório.
  - Todos os `agents.md` existentes nos escopos aplicáveis são injetados com cabeçalho explícito de precedência.
- **Autonomia controlada por hooks:** os hooks criam e mantêm `facts/`, `memories/brief.md`, `memories/domains/`, `memories/work/`, `skills/{nome}/` (`SKILL.md`, `scenarios/`, `scripts/`, `.env.example`, `.gitignore` cobrindo `.env`), sem nunca modificar `agents.md`.

### 2. Fluxo de Ciclo de Vida dos Hooks

```mermaid
flowchart TD
    SS["SessionStart (session_start)"] --> BOOT["Garante layout base + .gitignore"]
    BOOT --> INJ["Injeta agents.md (Subprojeto > Projeto > Usuário), memories/brief.md, memories/domains/overview.md, memories/work/overview.md e catálogo skills/"]
    INJ --> CACHE["Registra caminhos no SessionReadCache"]

    PTU["PreToolUse (tool_calling_before)"] --> DRIFT{"Invoca script de skill?"}
    DRIFT -->|Sim| ENV["Compara .env.example vs .env (sem vazar valores)"]
    ENV -->|Drift faltante| BLKENV["Bloqueia (HOOK_BLOCKED) listando chaves faltantes"]
    ENV -->|OK| GLOB
    DRIFT -->|Não| GLOB{"Match globs/triggers em domains/ ou skills/?"}
    GLOB -->|Já no cache| ALLOW["Permite execução"]
    GLOB -->|Não lido + Mutação/Execução| BLKINJ["Marca no cache + Bloqueia (HOOK_BLOCKED) + Injeta conteúdo para retentativa segura"]
    GLOB -->|Não lido + Leitura| PASSINJ["Marca no cache + Injeta sem bloquear (appendContext)"]

    CMP["Compact / PreCompact / SessionReset"] --> CLR["Limpa SessionReadCache da sessão"]
    CLR --> NEXT["Próximo turno reinjeta baseline automaticamente"]

    STOP["Stop (agent_message_after, async: true)"] --> GUARD{"LILKA_INTERNAL=1 ou DOTAGENTS_INTERNAL=1?"}
    GUARD -->|Sim| NOOP["Encerra imediatamente (anti-recursão)"]
    GUARD -->|Não| EXT["Extrator em background: dedup rg/grep sobre .agents/ + append atômico em facts/YYYY-MM-DD[-usuario].md"]
    EXT --> WORK["Atualiza memories/work/{trabalho-da-sessao}.md + memories/work/overview.md"]
    WORK --> TRIG{"Gatilho Consolidador (>=15 pendentes OU >=10 min inativo OU session_end)?"}
    TRIG -->|Não| DONE["Conclui sem bloquear"]
    TRIG -->|Sim| CONS["Consolidador (lock por escopo): lê após checkpoint -> atualiza brief.md, domains/, work/, skills/ -> avança checkpoint -> poda segura"]
```

---

## Fase 1 — Extensões do SDK, Contratos e Runtime de Lifecycle

**Objetivo:** suportar `SessionStart` com injeção de contexto, `PreToolUse` com bloqueio + contexto injetado, e o evento `SessionReset` de primeira classe.

### Alterações

1. **`src/shared/dotagents-sdk/define-hook.ts`:**
   - Adicionar `'session_reset'` em `DOTAGENTS_HOOK_EVENTS`.
   - Adicionar entrada `session_reset` em `DotAgentsHookEventMap` (`payload: DotAgentsBaseHookEvent<'session_reset'> & { readonly reason?: string }`, `result: void`).
   - Permitir `DotAgentsContextHookReturn & DotAgentsMetadataHookReturn` no retorno de `session_start`.
2. **`src/server/shared/hooks/hook-contracts.ts`:**
   - Adicionar `'session_reset'` em `HookEventNameSchema` e em `EFFECTS_BY_EVENT` (`new Set<string>([])`).
   - Liberar `'context.append'` em `EFFECTS_BY_EVENT.session_start` (`new Set(['run.metadata.patch', 'context.append'])`).
3. **`src/server/lilka/messages/domain/services/stable-agent-lifecycle.ts`:**
   - Em `resolveEventName`, mapear `boundary === 'context' && ctx.operationKind === 'reset' && phase === 'before'` para `'session_reset'`.
4. **`src/server/lilka/hooks/application/runtime/scoped-lifecycle-sink.ts` & `src/server/lilka/messages/outbound/adapters/scoped-conversation-context-plan.executor.ts`:**
   - Adicionar buffer limitado `pendingSessionStartContext` no `ScopedLifecycleSink` (chaveado por `runId` e `conversationId`) para capturar `state.dotAgentsAppendedContext` retornado por hooks de `session_start`.
   - Expor `drainSessionStartContext(runId?: string, conversationId?: string)` e consumi-lo em `ScopedConversationContextPlanExecutor.execute()` para incluir `instructions` e `memory` vindos do `session_start` diretamente na montagem de contexto da conversa.
5. **`src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts` & `src/server/lilka/messages/outbound/adapters/acp-workspace-bridge.ts`:**
   - Em `buildBlockedHookResult` e `buildBridgeBlockedResult`, anexar `injectedMemoryContext` quando `beforeState.dotAgentsAppendedContext` contiver conteúdo injetado junto ao `block`, garantindo que o modelo receba os axiomas/regras no próprio retorno bloqueado.
6. **Emissão de `session_reset`:**
   - `src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts`: ao truncar histórico com `editFromMessageId`, emitir `boundary: 'context', operationKind: 'reset', phase: 'before'` no sink (via `stableLifecycle` / sink).
   - `src/server/lilka/conversations/domain/use-cases/delete-conversation.use-case.ts`: emitir `session_reset` com `conversationId` antes de encerrar a conversa.
7. **Paridade de UI, Codecs e i18n para `session_reset`:**
   - `src/client/lilka/features/hooks/hook-moments.ts`: adicionar `descriptor('session_reset', 'session', AGENT_AGENCY_SCRIPT)`.
   - `src/client/lilka/i18n/{en,pt,es}.ts`: adicionar `hooks.event.session_reset` e `hooks.event.session_reset.help`.
   - `src/server/shared/dotagents/dotagents-hook-claude.codec.ts`: adicionar mapeamentos `Compact` → `context_compression_after` e `SessionReset` → `session_reset`.
   - `src/server/shared/dotagents/dotagents-memory.schema.ts`: adicionar `PreCompact` e `SessionReset` em `DotAgentsMemoryHookEventSchema` e `DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES`; adicionar `retention_days` (default `7`) em `MemoryRetentionConfigSchema`.

### Validação da Fase 1
- Atualizar e rodar `hook-contracts.test.ts`, `resolve-event-name.test.ts`, `hook-moments.test.ts` e `dotagents-sdk.test.ts`.

---

## Fase 2 — Helpers Core do Hookpack `lilka-hooks` (Layout, Busca `rg`/grep, Prompts, Skills, Facts, Work e Consolidação)

**Objetivo:** reestruturar os módulos internos `_*.ts` em `src/server/lilka/hooks/outbound/packs/lilka-hooks/` para implementar toda a mecânica determinística e os prompts internos do Extrator e Consolidador.

### Alterações em `src/server/lilka/hooks/outbound/packs/lilka-hooks/`

1. **`helpers-core.data.ts`:**
   - **`_scopes.ts`:**
     - `ResolvedMemoryScope` canônico (v0 limpo, sem `legacyMemoryRoot`):
       - `agentsRoot`, `agentsMdPath` (`agents.md`), `factsRoot` (`facts/`), `memoryRoot` (`memories/`), `briefPath` (`memories/brief.md`), `domainsRoot` (`memories/domains/`), `domainsOverviewPath` (`memories/domains/overview.md`), `workRoot` (`memories/work/`), `workOverviewPath` (`memories/work/overview.md`), `skillsRoot` (`skills/`), `evalsRoot` (`evals/`).
     - `factFilePathForScope(scope, userFirstName, now)`:
       - Usuário: `~/.agents/facts/YYYY-MM-DD.md`.
       - Projeto/Subprojeto: `.agents/facts/YYYY-MM-DD-{usuario}.md`.
     - `ensureScopeLayout(scope)`: cria sob demanda `facts/`, `memories/domains/`, `memories/work/`, `skills/` e garante entradas `.env` e `skills/*/.env` em `{agentsRoot}/.gitignore` (sem criar nem modificar `agents.md`).
     - `readEffectiveMemoryConfig(scopes)`: lê `memories/config.yaml` / `config.yaml` em ordem `Usuário -> Projeto -> Subprojeto` para:
       - `consolidationTrigger` (`'hybrid' | 'threshold' | 'on_fact' | 'manual'`, default `'hybrid'`)
       - `pendingFactsThreshold` (default `15`)
       - `idleTimeoutMinutes` (default `10`)
       - `autoPruneConsolidated` (default `true`)
       - `retentionDays` (default `7`)
       - `evalModelPreference` (default `'auto'`)
     - `withScopeFileLock(lockPath, fn)`: lock cooperativo atômico (`wx` com stale-lock recovery e limpeza em `finally`) + escrita atômica (`write tmp + rename`) para eliminar corridas entre workers em background.
   - **`_frontmatter.ts`:** manter parser de YAML frontmatter (`name`, `description`, `globs`, `triggers`, `requires`) e matching de `globs`/`triggers` com retorno do corpo limpo (sem frontmatter).
   - **`_search.ts`:**
     - Busca textual direta sobre `.agents/` e `~/.agents/` com pipeline:
       1. `rg` (`ripgrep`) assíncrono com `LILKA_INTERNAL=1`, `--no-ignore`, `--hidden`, `--glob '!.git'`, `--glob '!**/.env'` (nunca busca dentro de `.env`!).
       2. Fallback `grep -rnI` quando `rg` não estiver instalado no ambiente.
       3. Fallback FS puro em Node (`readdir`/`readFile`) como última rede de segurança.
     - Expor `searchDotAgentsText(scopes, query, options)` (retorna `{ filePath, lineNumber, line }[]`) e funções de deduplicação semântica/lexical (`isSemanticallyDuplicateText`, `normalizeForComparison`, `significantTokens`).
   - **`_session-cache.ts`:**
     - Manter cache por `sessionKey` (`hasReadInSession`, `markReadInSession`, `clearSessionReadCache`, `clearAllSessionReadCaches`) e tracking de baseline injetado (`hasBaselineInjected`, `markBaselineInjected`).

2. **`helpers-prompts.data.ts` [NEW] (`_prompts.ts`):**
   - **`EXTRACTOR_SYSTEM_PROMPT` & `buildExtractorUserPrompt(...)`:**
     - Regras estritas: extrair somente fatos duráveis novos (decisões técnicas com motivo, descobertas de contrato/API/erro, invariantes de domínio, preferências explícitas do usuário, procedimentos reutilizáveis); ignorar ruído transitório, código trivial e **nunca** incluir segredos/tokens/chaves; rotear exclusivamente para `subproject`, `project` ou `user`; retornar linhas estruturadas `SCOPE | <fato conciso>` ou `NONE`.
   - **`CONSOLIDATOR_SYSTEM_PROMPT` & `buildConsolidatorUserPrompt(...)`:**
     - Protocolo incremental: recebe apenas linhas novas após `<!-- consolidated-until: HH:MM:SS -->` e resumo dos arquivos-alvo existentes; classifica cada fato em `DESCARTAR | BRIEF | DOMAIN | SKILL | WORK`; aplica atualização mínima cirúrgica; **nunca propõe edição em `agents.md`** (regras/preferências automáticas vão para `memories/brief.md`); usa linguagem de negócio e axiomas numerados `[AXI-XX]` em `memories/domains/{entidade}/{evento}.md`; marca `structuralImpact: true` apenas quando `overview.md` precisa mudar; retorna JSON estrito.
   - **`WORK_CONSOLIDATOR_SYSTEM_PROMPT` & `buildWorkConsolidatorPrompt(...)`:**
     - Produz/atualiza de forma concisa a memória de trabalho consolidada da sessão (`memories/work/{trabalho-feito-na-sessao}.md`: Objetivo, Decisões, Alterações/Evidências, Próximos Passos) e linha de resumo para `memories/work/overview.md`.

3. **`helpers-skills.data.ts` [NEW] (`_skills.ts`):**
   - `ensureSkillGitignore(agentsRoot)`: garante de forma idempotente em `{agentsRoot}/.gitignore` (e, se projeto git, no `.gitignore` do repositório quando seguro) as regras `.env` e `skills/*/.env`.
   - `ensureSkillStructure(scope, slug, input)`: cria/atualiza `skills/{slug}/SKILL.md`, diretórios `scenarios/` e `scripts/`, `.env.example` (preservando chaves existentes, sem criar `.env` com segredos) e atualiza `.gitignore`.
   - `collectActiveSkillCatalog(scopes)`: cataloga skills em `Subprojeto > Projeto > Usuário` (`name`, `description`, `scope`, `hasScripts`, `hasEnvExample`).
   - `inspectSkillEnvDrift(scopes, toolName, toolInput)`:
     - Identifica se a chamada executa script de uma skill (`execute_skill_script`, `run_skill_script`, `execute_skill_catalog_script`, ou comandos shell contendo `.agents/skills/{nome}/scripts/` ou `skills/{nome}/scripts/`).
     - Lê apenas os **nomes das chaves** (nunca valores) de `.env.example` e `.env`.
     - Retorna `{ skillName, skillDir, missingInEnv, extraInEnv, envMissing, gitignoreMissing }`.

4. **`helpers-memory.data.ts`:**
   - **`_facts.ts`:**
     - Formato canônico em `facts/YYYY-MM-DD[-{usuario}].md`: linhas `- [HH:MM:SS] <fato>` e marcador de checkpoint `<!-- consolidated-until: HH:MM:SS -->`.
     - `appendDeduplicatedFacts(ctx, scopes, candidates)`:
       - Deduplica via `_search.ts` (`rg`/`grep`) sobre `agents.md`, `memories/brief.md`, `memories/domains/`, `memories/work/`, `facts/` e `skills/`.
       - Roteamento exclusivo para 1 escopo.
       - Escrita atômica sob `withScopeFileLock` (criando cabeçalho `# Facts YYYY-MM-DD` se arquivo novo).
     - `parsePendingFactLines(source)`: lê **exclusivamente** linhas posicionadas abaixo do último marcador `<!-- consolidated-until: ... -->` (evitando perda ou duplicação mesmo quando dois fatos compartilham o mesmo segundo).
     - `advanceCheckpointAndPrune(filePath, lastConsolidatedTime, options)`:
       - Move/persiste `<!-- consolidated-until: HH:MM:SS -->` de forma atômica sob lock.
       - **Retenção segura:** quando `autoPruneConsolidated` estiver ativo, remove **somente** linhas de fato estritamente anteriores ao checkpoint persistido; arquivos diários de datas anteriores com 0 linhas pendentes após o checkpoint e mais antigos que `retentionDays` são removidos com segurança. Jamais descarta fatos não consolidados.
   - **`_work-memory.ts`** (substitui `_work-history.ts`):
     - `updateSessionWorkMemory(ctx, scopes, input)`:
       - Deriva slug estável da sessão (`{YYYY-MM-DD}-{slug-do-objetivo}` vinculado ao `conversationId`/`sessionKey`, mantendo mapeamento consistente durante a sessão).
       - Atualiza `memories/work/{trabalho-feito-na-sessao}.md` (usando `WORK_CONSOLIDATOR_SYSTEM_PROMPT` via `ctx.supportModel ?? ctx.model` com fallback determinístico).
       - Atualiza o índice `memories/work/overview.md` com resumo enxuto das sessões consolidadas mais recentes e links relativos para `{trabalho-feito-na-sessao}.md`.
       - Escreve sob lock atômico (`withScopeFileLock`) no escopo ativo (e no escopo `user` quando sem projeto).
   - **`_consolidation.ts`:**
     - `evaluateConsolidationTrigger(scope, config, options)`:
       - Conta fatos pendentes após o checkpoint em `facts/*.md` e verifica idade do fato pendente mais antigo / última consolidação (persistida via mtime ou `.consolidation-state.json` leve no diretório de estado em memória/escopo).
       - Dispara se `force` (`session_end`), ou `trigger === 'on_fact'` com `pending > 0`, ou `pending >= config.pendingFactsThreshold` (`15`), ou `elapsedMinutes >= config.idleTimeoutMinutes` (`10`) com `pending > 0`.
     - `consolidateScopeFacts(ctx, scope, config, options)`:
       - Executa sob lock por escopo (`withScopeFileLock`) e `withInternalExecution()`.
       - Lê apenas fatos pendentes após checkpoint.
       - Classifica via `CONSOLIDATOR_SYSTEM_PROMPT` (`ctx.supportModel ?? ctx.model`, com fallback determinístico).
       - Aplica atualizações cirúrgicas:
         - `BRIEF` → `memories/brief.md` (seção `## Diretrizes Aprendidas`, substituindo regra obsoleta quando `replaces` for informado; **nunca altera `agents.md`**).
         - `DOMAIN` → `memories/domains/{entidade}/{evento}.md` (frontmatter `globs`/`triggers`, axiomas `[AXI-XX]`) + `memories/domains/{entidade}/overview.md` (só quando novo evento ou `structuralImpact: true`) + `memories/domains/overview.md` (índice geral de domínios).
         - `SKILL` → `ensureSkillStructure()` em `skills/{nome}/` (`SKILL.md`, `scenarios/`, `scripts/`, `.env.example`, `.gitignore`).
         - `WORK` → incorpora decisão/marco em `memories/work/` + `memories/work/overview.md`.
       - Regenera seções dinâmicas de `memories/brief.md` (preservando diretrizes aprendidas e resumindo domínios ativos + trabalho recente + ponteiros recorrentes).
       - Só após sucesso de todas as atualizações, avança o checkpoint e aplica retenção segura em `facts/*.md`.
   - **`_import-memory.ts`:**
     - Alinhar para importar fontes externas para `memories/brief.md` e `memories/work/` (+ atualizar `memories/work/overview.md`), sem escrever em `agents.md` automaticamente nem em `memory/BRIEF.md`.

5. **`helpers-evals.data.ts`:**
   - Atualizar `buildDeduplicationCorpus` para ler `agents.md`, `memories/brief.md`, `memories/domains/`, `memories/work/`, `facts/` e `skills/` (removendo referência a `BRIEF.md` e `history.md`).

---

## Fase 3 — Hooks do Pack `lilka-hooks` (`hooks.data.ts`)

**Objetivo:** registrar todos os hooks do novo ciclo de vida no pack oficial `lilka-hooks` (preservando `guard_destructive_shell`, `tool_error_triage`, `context_history_pruner`, `capture_eval_signal` e `consolidate_evals`).

### Hooks de Memória, Agents e Skills no Pack

1. **`session_context_injection.ts` (`event: 'session_start'`):**
   - Curto-circuita se `isInternalExecution()`.
   - Resolve escopos (`Subprojeto > Projeto > Usuário`) e chama `ensureScopeLayout()` para o escopo ativo.
   - Injeta via `appendContext`:
     - Cabeçalho explícito de precedência (`Subprojeto > Projeto > Usuário` técnico; `Usuário` para estilo/comunicação salvo convenção do repo).
     - Todos os `agents.md` encontrados nos escopos aplicáveis (na ordem `Subprojeto > Projeto > Usuário`).
     - `memories/brief.md` de cada escopo aplicável.
     - `memories/domains/overview.md` de cada escopo aplicável.
     - `memories/work/overview.md` de cada escopo aplicável.
     - Catálogo enxuto de `skills/` (`name` + `description` + escopo).
   - Marca cada arquivo e o baseline no `_session-cache.ts`.
2. **`turn_context_reinject.ts` (`event: 'user_message_before'`):**
   - Curto-circuita se `isInternalExecution()`.
   - Se o cache da sessão estiver vazio (ex.: logo após `Compact`, `PreCompact` ou `SessionReset`), executa exatamente o mesmo helper compartilhado do `SessionStart` para reinjetar o baseline sem duplicar quando já estiver em cache.
   - Faz match de `triggers` do prompt do usuário contra `memories/domains/**/*.md` e `skills/*/SKILL.md` ainda não lidos no cache, injetando o corpo sem frontmatter e marcando no cache.
3. **`pre_tool_memory_guard.ts` (`event: 'tool_calling_before'`):**
   - Curto-circuita se `isInternalExecution()`.
   - **Checagem de drift `.env.example` vs `.env` em scripts de skills:**
     - Chama `inspectSkillEnvDrift(scopes, event.toolName, event.toolInput)`.
     - Se houver `missingInEnv.length > 0` ou `envMissing`: retorna `{ block: { reason: ... } }` listando exatamente a skill, o caminho de `.env.example` e as variáveis ausentes em `.env`.
     - Se houver `extraInEnv` ou `gitignoreMissing`, anexa alerta via `appendContext` (e garante `.gitignore`).
   - **Match de `globs`/`triggers` + cache de leitura da sessão:**
     - Busca `memories/domains/{entidade}/{overview.md|{evento}.md}` e `skills/{nome}/SKILL.md` na ordem `Subprojeto > Projeto > Usuário`.
     - Filtra documentos ainda não presentes no `_session-cache.ts`.
     - Quando houver documentos casados não lidos:
       - Marca todos como lidos no `_session-cache.ts` (garantindo que a retentativa imediata passe).
       - Se `event.toolName` for tool de **mutação/execução** (`file_write`, `edit_file`, `write_file`, `multi_edit`, `file_replace_text`, `file_edit_range`, `file_delete`, `ast_edit`, `run_shell`, `run_command`, `shell_exec`, `bash`, `execute_skill_script`, `run_skill_script`, `execute_skill_catalog_script`): retorna `{ appendContext: [{ section: 'memory', content }], block: { reason: 'Domínio/skill obrigatório ainda não lido nesta sessão. Revise o contexto injetado abaixo e refaça a operação respeitando os axiomas.' } }`.
       - Caso contrário (tools somente-leitura): retorna `{ appendContext: [{ section: 'memory', content }] }` sem bloquear.
4. **`pre_compact_reset_cache.ts` (`event: 'context_compression_before'`):**
   - Limpa `SessionReadCache` da sessão.
5. **`compact_reset_cache.ts` (`event: 'context_compression_after'`):**
   - Limpa `SessionReadCache` da sessão.
6. **`session_reset_cache.ts` (`event: 'session_reset'`):**
   - Limpa `SessionReadCache` da sessão.
7. **`stop_memory_pipeline.ts` (`event: 'agent_message_after'`, `async: true`):**
   - Curto-circuita se `isInternalExecution()`.
   - Executa em background não-bloqueante (sob `withInternalExecution()`):
     1. **Extrator:** extrai fatos duráveis com `EXTRACTOR_SYSTEM_PROMPT` (`ctx.supportModel ?? ctx.model` + fallback determinístico), deduplica via `rg`/`grep` sobre `.agents/` e faz append atômico em `facts/YYYY-MM-DD[-{usuario}].md`.
     2. **Memória de trabalho:** atualiza `memories/work/{trabalho-feito-na-sessao}.md` e `memories/work/overview.md`.
     3. **Gatilho do Consolidador:** avalia `evaluateConsolidationTrigger` (`>= 15` pendentes OU `>= 10 min` inativo) para cada escopo e, quando ativado, executa `consolidateScopeFacts` (atualização cirúrgica em `memories/brief.md`, `memories/domains/`, `memories/work/`, `skills/`, avanço de checkpoint e retenção segura).
8. **`consolidate_memory.ts` (`event: 'session_end'`, `async: true`):**
   - Curto-circuita se `isInternalExecution()`.
   - Executa flush de consolidação (`force: true` quando houver fatos pendentes) em todos os escopos resolvidos.

*(Obs.: remover os hooks obsoletos `extract_facts`, `extract_tool_facts`, `update_work_history` substituídos pelo `stop_memory_pipeline` unificado — ou manter extração de tool facts em `tool_calling_after` apontando para o novo `facts/*.md` se desejado; manter `extract_tool_facts` alinhado ao novo `facts/*.md` garante captura de descobertas técnicas em tool outputs extensos sem custo no turno principal!)*

---

## Fase 4 — Alinhamento da Camada Compartilhada (`DotAgentsMemory*`, `MemoryRouter`, `import-memory` e Seed)

**Objetivo:** eliminar divergências entre os hooks e o restante do servidor/CLI/UI.

### Alterações
1. **`src/server/shared/dotagents/dotagents-slug.ts`:**
   - Atualizar constantes de `DOTAGENTS_LAYOUT`:
     - `factsDir: 'facts'` (raiz de `.agents/facts`)
     - `memoryBriefFile: 'memories/brief.md'`
     - `memoryDomainsDir: 'memories/domains'`
     - `memoryDomainsOverviewFile: 'memories/domains/overview.md'`
     - `memoryWorkDir: 'memories/work'`
     - `memoryWorkOverviewFile: 'memories/work/overview.md'`
   - Remover constantes legadas sem uso (`memoryFactsDir`, `memoryWorkHistoryFile`, `memoryChroniclesDir` onde substituídas).
2. **`src/server/shared/dotagents/dotagents-plural-migration.ts`:**
   - Remover a exceção antiga `hasDotAgentsMemoryLayout` (que mantinha `.agents/memory/BRIEF.md` e `facts/*.txt`), preservando a migração segura padrão de `memory/` → `memories/` e `knowledge/` → `knowledges/`.
3. **`src/server/lilka/memories/domain/services/dotagents-memory-files.service.ts`:**
   - `ensureLayout`: cria `facts/`, `memories/domains/`, `memories/work/`, `skills/` e `memories/config.yaml` (sem `chronicles/`).
   - `appendFact` / `readFacts` / `listFactFiles` / `readConsolidatedUntil` / `writeConsolidatedUntil`: operar em `{scopeRoot}/facts/YYYY-MM-DD[-{usuario}].md` com lock via `DotAgentsFileMutex`.
   - `updateWorkOverview` / `writeWorkSession`: operar em `memories/work/overview.md` e `memories/work/{slug}.md`.
   - `listDirectoryTree`: continuar listando `.agents/memories/` de forma segura (sem quebrar `NativeMemoryPanel`).
4. **`src/server/lilka/memories/domain/services/dotagents-consolidation.service.ts`:**
   - Alinhar para ler `{scopeRoot}/facts/*.md`, escrever regras aprendidas em `memories/brief.md` (sem tocar `agents.md`), atualizar `memories/domains/` (com `[AXI-XX]`) e `memories/work/`, avançar checkpoint e podar somente linhas já consolidadas (sem `rollupChronicle`).
5. **`src/server/lilka/memories/domain/services/dotagents-external-memory-import.service.ts`, `scripts/import-memory.ts` & `src/server/lilka/tools/outbound/seed/dotagents-hook-pack-tools.data.ts`:**
   - Atualizar destino de importação para `memories/brief.md` e `memories/work/` (atualizando `memories/work/overview.md`), sem escrever em `memory/BRIEF.md` nem mutar `agents.md` automaticamente.
6. **`src/server/lilka/memories/inbound/routers/memory.router.ts` & `memory.dto.ts`:**
   - Alinhar `readMemoryTree` para ler `facts/`, `memories/domains/` e `memories/work/overview.md` (mantendo o campo DTO ou atualizando + `bun run generate` para tRPC).
7. **`src/server/lilka/messages/domain/services/dotagents-memory-hook-runtime.service.ts`:**
   - Alinhar referências a `DOTAGENTS_LAYOUT` para compilar limpo e manter consistência com o novo layout.
8. **`src/server/lilka/hooks/outbound/migration/dotagents-hooks.seed.ts` & `dotagents-hook-loader.service.ts`:**
   - Aumentar `version` de `LILKA_HOOKS_PACK_DEFINITION` (ex.: `'2.0.0'`) e garantir que `syncOfficialHookPack` remova arquivos de hooks aposentados do pack sincronizado (ex.: `_work-history.ts`, `update_work_history.ts`, `extract_facts.ts` quando substituídos) sem apagar hooks customizados do usuário.

---

## Fase 5 — Verificação, Testes Automatizados e Validação End-to-End

### 5.1 Testes Novos e Atualizados

1. **`test/integration/server/lilka/hooks/lilka-hooks-memory.integration.test.ts`:**
   - **Layout e controle por hooks:** verifica criação automática de `facts/`, `memories/domains/`, `memories/work/`, `skills/{nome}/` (`SKILL.md`, `scenarios/`, `scripts/`, `.env.example`, `.gitignore` cobrindo `.env`), e confirma que `agents.md` nunca é modificado pelos hooks/Consolidador.
   - **Precedência e `SessionStart`:** confirma injeção em `session_start` (e propagação via `ScopedLifecycleSink` + `ScopedConversationContextPlanExecutor`) de todos os `agents.md` na ordem `Subprojeto > Projeto > Usuário` com cabeçalho explícito, `memories/brief.md`, `memories/domains/overview.md`, `memories/work/overview.md` e catálogo de `skills/`.
   - **`PreToolUse` (bloqueia e injeta se não lido + drift `.env`):**
     - Mutação/execução (`file_write`, `run_shell`) em alvo casado por `globs`/`triggers` não lido → bloqueia (`HOOK_BLOCKED`), entrega `injectedMemoryContext` (sem frontmatter) e marca no cache; segunda chamada imediata passa sem bloqueio.
     - Leitura (`file_read`) em alvo casado não lido → injeta sem bloquear; segunda leitura não reinjeta.
     - Script de skill com `.env.example` contendo chaves ausentes em `.env` → bloqueia com lista exata de chaves faltantes (sem vazar valores); com `.env` preenchido → passa.
   - **`Compact` / `PreCompact` / `SessionReset`:** confirma limpeza do `SessionReadCache` nos 3 eventos (`context_compression_before`, `context_compression_after`, `session_reset`) e reinjeção defensiva automática no turno seguinte e na próxima tool call.
   - **`Stop` não-bloqueante + anti-recursão:**
     - Executa `agent_message_after` com `async: true` sem bloquear retorno; `waitForPendingAsyncHooks()` confirma append atômico em `facts/YYYY-MM-DD[-{usuario}].md` com deduplicação via `rg`/grep sobre `.agents/` e atualização de `memories/work/overview.md` + `memories/work/{trabalho-feito-na-sessao}.md`.
     - Avalia gatilho híbrido do Consolidador (`>= 15` fatos pendentes ou `>= 10` min de inatividade) + flush em `session_end`: lê apenas após `<!-- consolidated-until: ... -->`, atualiza `memories/brief.md` (não `agents.md`), `memories/domains/{entidade}/{evento}.md` (com `[AXI-XX]`), `memories/work/`, `skills/`, avança checkpoint e poda com segurança apenas linhas já consolidadas (preservando linhas não consolidadas).
     - Confirma curto-circuito total quando `LILKA_INTERNAL=1` ou `DOTAGENTS_INTERNAL=1`.
2. **Testes unitários e de contrato atualizados:**
   - `test/unit/server/lilka/modules/hooks/hook-contracts.test.ts` (`session_reset` + `context.append` em `session_start`)
   - `test/unit/server/lilka/modules/messages/domain/services/resolve-event-name.test.ts` (`session_reset`)
   - `test/unit/client/lilka/features/hooks/hook-moments.test.ts` (`session_reset` + i18n)
   - `test/unit/server/lilka/modules/memories/memory-runtime-and-storage.test.ts` (novo layout `facts/*.md`, `memories/brief.md`, `memories/work/overview.md`, retenção segura)
   - `test/integration/server/lilka/hooks/lilka-hooks-evals.integration.test.ts` (regressão dos hooks de evals)
   - `test/unit/server/shared/dotagents/dotagents-plural-migration.test.ts` (regressão de migração plural)
   - `test/unit/server/lilka/modules/messages/outbound/adapters/tool-set-builder.adapter.test.ts` (bloqueio + `injectedMemoryContext` em `tool_calling_before`)

### 5.2 Portões de Validação (DoD)

1. `rtk bun run generate` (se houver alteração em DTO/router tRPC).
2. `rtk bun --config=src/infrastructure/repo/configs/bunfig.toml test test/integration/server/lilka/hooks/lilka-hooks-memory.integration.test.ts test/integration/server/lilka/hooks/lilka-hooks-evals.integration.test.ts test/unit/server/lilka/modules/hooks/hook-contracts.test.ts test/unit/server/lilka/modules/messages/domain/services/resolve-event-name.test.ts test/unit/client/lilka/features/hooks/hook-moments.test.ts test/unit/server/lilka/modules/memories/memory-runtime-and-storage.test.ts test/unit/server/shared/dotagents/dotagents-plural-migration.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/tool-set-builder.adapter.test.ts`
3. `rtk bun run typecheck` (`tsc --noEmit`) — 0 erros.
4. `rtk bun run lint` (Biome nos arquivos alterados) — 0 erros.
5. Verificação de bootstrap real (`DotAgentsHooksSeed`) garantindo `~/.agents/hooks/lilka-hooks/` sincronizado e carregável sem erros pelo `DotAgentsHookLoaderService`.
