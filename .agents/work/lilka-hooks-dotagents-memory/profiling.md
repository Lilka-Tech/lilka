# Profiling Técnico — Hookpack `lilka-hooks` (Memória `.agents` / `dotagents`)

## 1. Objetivo e Contrato da Tarefa

Implementar o hookpack `lilka-hooks` usando exatamente o formato nativo de definição, persistência e execução de Hook Packs do Lilka (TypeScript em `.agents/hooks/<pack>/`), equipando o `lilkagent` com o ciclo de vida completo de memória `.agents` (`dotagents`):

- **Tudo explícito em `lilka-hooks`:** injeção de início de sessão, guarda/injeção pré-ferramenta (`globs` + enforcement opcional de `work/{slug}/`), reset em compactação, extração esparsa `async` de `facts/*.txt` com deduplicação contra memória + `skills/`, atualização `async` de `work/history.md` com teto de tamanho `X`, consolidação `async` com checkpoint `# consolidated-until: HH:MM` e regeneração de `BRIEF.md`.
- **Invariantes obrigatórios:**
  - Sem novo manifesto (`pack.json`) e sem reescrever o sistema de hooks existente.
  - Sem `chronicles/`, sem `entity.md`, sem `events.jsonl`, sem banco vetorial/embeddings, sem agentes ocultos paralelos, sem hook de build e sem camada complexa de locking/mutex distribuído.
  - Precedência técnica `Subprojeto > Projeto > Usuário`; precedência de estilo/comunicação `Usuário` (salvo convenção explícita do repositório).
  - Isolamento anti-recursão via variável de ambiente (`LILKA_INTERNAL=1`).
  - Importação sob demanda (`import-memory`) para `CLAUDE.md`, `AGENTS.md`, `.cursor/rules/*.mdc`, `GEMINI.md` etc. distribuindo em `BRIEF.md`, `agents.md` e `work/`.
  - Código seguindo os padrões do repositório, nomes autoexplicativos e sem comentários inline.

---

## 2. Contrato Nativo de Hook Packs no Lilka

### 2.1 Estrutura de arquivos e SDK
- **SDK:** `src/shared/dotagents-sdk/define-hook.ts` exporta `defineHook`, `defineHookPack`, `composeHooks`, `isDefinedHook`, `isDefinedHookPack` e os 16 eventos canônicos (`DOTAGENTS_HOOK_EVENTS`).
- **Layout em disco:**
  - Global/Usuário: `~/.agents/hooks/<packSlug>/index.ts` + `<hookSlug>.ts` (+ módulos auxiliares prefixados com `_`, ex.: `_memory.ts`).
  - Projeto: `{project}/.agents/hooks/<packSlug>/index.ts` + `<hookSlug>.ts`.
  - O projeto sobrepõe o global quando o `packSlug` coincide (`DotAgentsHookLoaderService.loadRuntimePackCatalog`, linhas 857–892).
- **Resolução de módulos em runtime:** `registerDotAgentsModuleResolver` (`src/server/shared/dotagents/dotagents-module-resolver.ts`) usa `Bun.plugin` no namespace `dotagents:`, resolvendo `@dotagents/sdk`, `zod`, `@agents/*` e imports relativos `./_*` sem `node_modules` nem `tsconfig.json` dentro de `.agents/`.
- **Invalidação e hot-reload:** `DotAgentsHookLoaderService.readHookPack` (linhas 1020–1060) calcula fingerprint (`ino:mtimeMs:size`) de todos os arquivos `.ts` irmãos (inclusive `_*`) e invalida o cache do barrel `index.ts` quando qualquer arquivo muda. Sibling files prefixados com `_` são ignorados na listagem de hooks da UI, mas permanecem importáveis pelos hooks e são copiados literalmente por `cloneGlobalHooksDirectory` / `linkGlobalHookPack` (`dotagents-hook-loader.service.ts:1372`).

### 2.2 Registro, persistência, catálogo e vínculo ao `lilkagent`
- **Persistência nativa:** `DotAgentsHookLoaderService` (`src/server/lilka/hooks/application/services/dotagents-hook-loader.service.ts`) oferece `createHookPack`, `saveHookPackSource`, `savePackHookSource`, `setPackHookEnabled`, `linkGlobalHookPack`, `cloneAllGlobalHooksToProject`, `installOfficialHookPack`, `readAgentBindings` e `writeAgentBindings`.
- **Seed de bootstrap:** `LilkaBootstrapOrchestrator.runDeferredBootstrap()` (`src/server/lilka/bootstrap/lilka-bootstrap.orchestrator.ts:65-67`) executa em ordem:
  1. `UserConfigSeed.runBootstrap()`
  2. `DotAgentsHooksSeed.runBootstrap()` (`src/server/lilka/hooks/outbound/migration/dotagents-hooks.seed.ts`) — hoje semeia apenas `default-safety` em `~/.agents/hooks/default-safety/`.
  3. `GlobalDefaultAgentSeed.runBootstrap()` (`src/server/lilka/agents/outbound/seed/global-default-agent.seed.ts`) — hoje chama `ensureDefaultHookPackBinding()` (linhas 282–297), vinculando `hook_pack: default-safety` no `~/.agents/agents/lilkagent/AGENT.md` somente se `hookPack` e `hooks` estiverem vazios.
- **Catálogo oficial:** `OFFICIAL_HOOK_PACKS` (`src/server/lilka/hooks/outbound/catalog/official-hook-packs.catalog.ts`) hoje expõe `claude-code` e `codex` (instaláveis via tRPC `installOfficialHookPack`).
- **Projeção em projetos:** `ProjectHarnessService.initializeSnapshot()` (`src/server/lilka/harness/application/services/project-harness.service.ts:92`) chama `cloneGlobalHooksDirectory(resolveDotAgentsUserRoot(), portable.root, { overwriteExisting: false })` ao inicializar `.agents/` no projeto.
- **Associação ao agente (`AGENT.md` / `agent.md`):** `DotAgentsHookLoaderService.resolveHooksForAgentEvent()` (`dotagents-hook-loader.service.ts:789-855`) localiza `{project}/.agents/agents/{slug}/AGENT.md|agent.md` (fallback `~/.agents/agents/{slug}/AGENT.md|agent.md`), lê `frontmatter.hook_pack` e retorna todos os hooks habilitados do pack cujo `hook.event === input.event`, ordenados por `hook.order`.
- **Contexto de execução (`DotAgentsContext`):** construído por `DotAgentsRuntimeContextFactory.build()` (`src/server/lilka/models/application/services/dotagents-runtime-context.factory.ts`) com `model`, `supportModel`, `decisions`, `actor`, `workspace`, `session`, `signal`, `log` e `host` (somente capabilities declaradas em `hook.capabilities`). `DotAgentsTsHookExecutorService` passa `allowUnavailableModel: true`, permitindo hooks determinísticos mesmo sem modelo configurado.

---

## 3. Ciclo de Vida Real de Eventos no Lilka

O fluxo de execução em `ScopedLifecycleSink.executeCaptured()` (`src/server/lilka/hooks/application/runtime/scoped-lifecycle-sink.ts`) hoje encadeia 3 camadas por evento:
1. `this.memoryRuntime` (`DotAgentsMemoryHookRuntime`, baseado em `.agents/hooks/memory.yaml`).
2. `this.tsHookExecutor` (`DotAgentsTsHookExecutorService`, executando hooks TS de `hook_pack` / `.agents/hooks/<event>/`).
3. Plano SQLite (`HookConfigurationRepository` + `ProjectHookDefaultsService`).

### Mapeamento Spec ↔ Eventos Nativos do Lilka

| Evento do Spec | Evento Nativo Lilka | Onde é emitido | Efeitos aceitos hoje (`hook-contracts.ts`) | Consumo efetivo pelo runtime |
|---|---|---|---|---|
| `SessionStart` | `session_start` (`run:before`) | `GenerateConversationStreamUseCase.execute()` (envolve cada geração) | `run.metadata.patch` | Metadados de trace apenas — **não injeta contexto no prompt** |
| `SessionStart` (injeção real) | `user_message_before` (`context:before`, `assembly`) | `ScopedConversationContextPlanExecutor.execute()` | `context.append`, `context.replace` | `sections.instructions` → `sessionContext`; `sections.memory`/`knowledge`/`files` → `turnContext` |
| `PreToolUse` | `tool_calling_before` (`tool:before`) | `ToolSetBuilderAdapter.withNativeLifecycle()` e `AcpWorkspaceBridge` | `tool.input.patch` (e `block` no executor TS) | `toolBlocked` bloqueia execução; `patchInput` altera args. **`appendContext` não é suportado nem entregue ao modelo** |
| `PostToolUse` | `tool_calling_after` (`tool:after`) | `ToolSetBuilderAdapter` e `AcpWorkspaceBridge` | `tool.output.patch` | Substitui retorno da tool entregue ao modelo |
| `Compact` | `context_compression_after` (`context:after`, `compression`) | `PrepareConversationContextUseCase.applyCompaction()` e `MidGenerationCompactionService.compactWithHook()` | `context.append`, `context.replace` | Dispara após compaction checkpoint |
| `Stop` / fim de turno | `agent_message_after` (`turn:after`) | `GenerateConversationStreamUseCase.execute()` | `reaction.dispatch` | Payload TS atual **não carrega texto do turno** (mensagens/resposta) |
| `SessionEnd` | `session_end` (`run:after`) | `GenerateConversationStreamUseCase.execute()` (mesmo escopo de `run` que envolve o turno) | `run.metadata.patch`, `reaction.dispatch` | Dispara ao término de cada geração `run` |

---

## 4. Sistemas de Memória e Hooks Existentes (Sobreposições)

O repositório já contém uma implementação anterior parcial da arquitetura DotAgents espalhada em serviços de infraestrutura — com **divergências diretas** em relação à especificação de `lilka-hooks`:

| Componente existente | Arquivo | Comportamento atual | Divergência frente ao spec `lilka-hooks` |
|---|---|---|---|
| Layout canônico | `src/server/shared/dotagents/dotagents-slug.ts` | `memoryDir: 'memories'`, `legacyMemoryDir: 'memory'`, inclui `chronicles/` | Spec define `.agents/memory/`, proíbe `chronicles/` |
| Migração plural | `src/server/shared/dotagents/dotagents-plural-migration.ts` | Renomeia/mescla `.agents/memory/` → `.agents/memories/` automaticamente | **Conflito destrutivo** se acionado sobre `.agents/memory/` criado pelo `lilka-hooks` |
| Schema memória/hooks | `src/server/shared/dotagents/dotagents-memory.schema.ts` | `hooks/memory.yaml`, `facts/*.md`, `[HH:MM:SS]`, `<!-- dotagents:consolidated-until: HH:MM:SS -->` | Spec usa TS hookpack `lilka-hooks`, `facts/*.txt` puro, `[HH:MM]`, `# consolidated-until: HH:MM` |
| Runtime YAML memória | `src/server/lilka/messages/domain/services/dotagents-memory-hook-runtime.service.ts` | Executa `hooks/memory.yaml`, checa `DOTAGENTS_INTERNAL`, usa `SessionReadCache` | Spec pede que tudo viva nos hooks explícitos do `lilka-hooks` |
| Arquivos de memória | `src/server/lilka/memories/domain/services/dotagents-memory-files.service.ts` | Escreve `memories/facts/*.md`, cria `chronicles/`, usa `DotAgentsFileMutex` | Spec pede `memory/facts/*.txt`, sem `chronicles/`, sem mutex complexo |
| Consolidação legada | `src/server/lilka/memories/domain/services/dotagents-consolidation.service.ts` | Lê `memories/facts/*.md`, cria `chronicles/`, não gera `BRIEF.md`, evento `.md` sem frontmatter/seções | Spec lê `memory/facts/*.txt`, faz update cirúrgico em `domains/{entidade}/{evento}.md` + `overview.md`, regenera `BRIEF.md`, sem `chronicles/` |
| Defaults SQLite do `lilkagent` | `src/server/lilka/hooks/domain/services/project-hook-defaults.service.ts` | Semeia hooks SQLite legados (`project-chronicles`, `memory-extraction`, `agents-md`, etc.) | Concorre/duplica injeção e extração se mantido ativo junto com `lilka-hooks` |
| Busca textual (`rg`) | `src/server/lilka/filesystem/outbound/adapters/grep-file-search.adapter.ts` | Já executa `rg` via `ExecHelper.execFile('rg', ...)` com fallback para `grep` | Padrão reutilizável para deduplicação determinística sem embeddings |

---

## 5. Lacunas e Conflitos Críticos Identificados (Gap Analysis)

### G1. Conflito `.agents/memory/` vs `.agents/memories/` (`migrateDotAgentsPluralDirs`)
- `NativeMemoryProjectionService.root()`, `DotAgentsMemoryFilesService`, `DotAgentsMemoryScopeService` e `DotAgentsConsolidationService` invocam `migrateDotAgentsPluralDirs()`, que **move `.agents/memory/` para `.agents/memories/`**.
- **Risco:** qualquer arquivo escrito por `lilka-hooks` em `.agents/memory/` pode ser movido silenciosamente para `.agents/memories/` na primeira chamada da UI de memória ou de sincronização nativa.
- **Evidência:** `src/server/shared/dotagents/dotagents-plural-migration.ts:5-8`, `src/server/lilka/memories/domain/services/native-memory-projection.service.ts:69-74`, `test/unit/server/shared/dotagents/dotagents-plural-migration.test.ts`.

### G2. `tool_calling_before` (`PreToolUse`) não entrega contexto injetado ao agente
- Em `src/shared/dotagents-sdk/define-hook.ts:128-137`, `src/server/shared/hooks/hook-contracts.ts:198` e `src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts:518-580`, o resultado de `tool_calling_before` aceita apenas `patchInput` e `block`.
- Mesmo que um hook em `tool_calling_before` escrevesse em `state.context.sections.memory`, o `ToolSetBuilderAdapter` ignora `before.context` e retorna ao modelo apenas o `result` da ferramenta.
- **Solução técnica necessária:** estender o contrato de `tool_calling_before` para suportar `appendContext` (ou efeito `context.append`) e acoplar esse contexto injetado ao retorno da ferramenta no `ToolSetBuilderAdapter` e no `AcpWorkspaceBridge` (ou anexar como bloco de contexto/aviso no resultado da tool sem alterar o contrato de entrada), de modo que o agente receba efetivamente o conteúdo do domínio/skill casado por `globs` naquela invocação.

### G3. `SessionStart` vs `user_message_before` e semântica de `session_end`
- No Lilka, `session_start` (`run:before`) não participa da montagem de prompt (`ScopedConversationContextPlanExecutor` emite `user_message_before` em `context:before`/`assembly`).
- Além disso, em `GenerateConversationStreamUseCase.execute()` (`generate-conversation-stream.use-case.ts:283-307`), o par `session_start`/`session_end` (`boundary: 'run'`) envolve **cada turno de geração**, enquanto `user_message_before` roda em cada turno.
- **Implicação:**
  - A injeção de início de sessão (`agents.md`, `BRIEF.md`, `domains/overview.md`, catálogo de skills) precisa ser emitida em `user_message_before` (usando `SessionReadCache` por `conversationId` para evitar reinjeção redundante quando não houve compactação, ou injetando no `sessionContext` / `turnContext` conforme o contrato de `ScopedConversationContextPlanExecutor`) e/ou `session_start` para inicialização de metadados/escopo.
  - Em `context_compression_after` (`Compact`), o cache de leituras da sessão é limpo — exigindo garantir que `conversationId` e `agentId` sejam propagados também em `MidGenerationCompactionService.compact()` (`mid-generation-compaction.service.ts:53-63`, onde hoje faltam).

### G4. Execução `async` não-bloqueante para hooks TS
- `DotAgentsHookSpec` (`src/shared/dotagents-sdk/define-hook.ts:171-189`) possui `parallel?: boolean`, mas **não possui `async?: boolean`**.
- `DotAgentsTsHookExecutorService.executeForEvent()` (`dotagents-ts-hook-executor.service.ts:81-196`) executa cada hook com `await this.runWithPolicy(...)`, bloqueando a resposta ao usuário.
- **Solução técnica necessária:** adicionar suporte opcional `async?: boolean` em `DotAgentsHookSpec` / `DefinedHook` e no `DotAgentsTsHookExecutorService` — quando `hook.async === true`, disparar a execução em background (com timeout, captura de erro em log/trace e tracking de promessas pendentes para drenagem limpa em testes/shutdown) sem bloquear o retorno do turno principal.

### G5. Enriquecimento do contexto e payload dos hooks TS
- **Subprojetos e nome do usuário:** `DotAgentsWorkspace` (`src/shared/dotagents-sdk/context.types.ts:342-348`) não inclui `subprojects` (de `ProjectEntity.subprojects`) nem `userName` (primeiro nome do autor em `UserSettingsEntity`, necessário para `YYYY-MM-DD-{usuario}.txt`).
  - Também convém detectar subprojetos dinamicamente caminhando de `cwd`/`targetPath` até `projectRoot` em busca de `.agents/` intermediário, combinando com `ProjectEntity.subprojects`.
- **Conteúdo do turno em `agent_message_after` / `session_end`:** `buildTypedPayload()` (`dotagents-ts-hook-executor.service.ts:274-296`) não entrega o texto da última troca (prompt do usuário + resposta do assistente + tool calls) nesses eventos. O hook de extração de `facts` e o de `work/history.md` precisam desse conteúdo — seja via enriquecimento do payload de `agent_message_after`/`session_end` (lendo do estado/mensagens recentes) ou via capability `conversations` já existente em `ctx.host`.

### G6. Vinculação do `lilka-hooks` ao `lilkagent` e preservação de `hook_pack`
- `DotAgentsHooksSeed` hoje só semeia `default-safety`.
- `GlobalDefaultAgentSeed.ensureDefaultHookPackBinding()` vincula `default-safety` ao `lilkagent` global.
- `ProjectLilkagentSeedService` não grava `hook_pack: lilka-hooks` no `lilkagent` do projeto.
- `PortableAgentCodec` (`src/server/shared/portable/portable-resource.codecs.ts:33-184`) **não parseia nem serializa `hook_pack` nem `support_model`**, o que sobrescreveria/perderia `hook_pack` quando `PortableConfigurationProjectionService.project()` reescreve `agents/lilkagent/agent.md`.

### G7. Isolamento anti-recursão (`LILKA_INTERNAL=1`)
- `ScopedLifecycleSink.executeCaptured()` (`scoped-lifecycle-sink.ts:78`) verifica apenas `process.env.DOTAGENTS_INTERNAL === '1'`.
- Precisamos aceitar `process.env.LILKA_INTERNAL === '1' || process.env.DOTAGENTS_INTERNAL === '1'` tanto no `ScopedLifecycleSink` e no `DotAgentsTsHookExecutorService` quanto no início de cada hook do `lilka-hooks` (defesa em profundidade), e propagar `LILKA_INTERNAL=1` em qualquer subprocesso/chamada interna.

### G8. Ação sob demanda `import-memory`
- Não existe hoje script/ação sob demanda para importar memórias externas (`CLAUDE.md`, `AGENTS.md`, `.cursor/rules/*.mdc`, `GEMINI.md` etc.) distribuindo em `BRIEF.md`, `agents.md` e `work/`.
- Pode ser entregue como módulo/script reutilizável dentro do ecossistema do hookpack + entrypoint acionável no Lilka (CLI / tRPC / tool sob demanda), **sem nenhum hook de build**.

---

## 6. Blast Radius (Arquivos e Testes Impactados)

### Núcleo de Hooks & SDK
- `src/shared/dotagents-sdk/define-hook.ts` (adição retrocompatível de `async?: boolean` e `appendContext` em `tool_calling_before`)
- `src/shared/dotagents-sdk/context.types.ts` (extensão retrocompatível de `DotAgentsWorkspace` / `DotAgentsSession` para `subprojects`, `userName`)
- `src/server/shared/hooks/hook-contracts.ts` (`context.append` permitido em `tool_calling_before`)
- `src/server/lilka/hooks/application/services/dotagents-ts-hook-executor.service.ts` (`async` fire-and-forget, anti-recursão `LILKA_INTERNAL=1`, propagação de `context.append` em `tool_calling_before`, payload de turno)
- `src/server/lilka/hooks/application/runtime/scoped-lifecycle-sink.ts` (`LILKA_INTERNAL=1`)
- `src/server/lilka/hooks/outbound/catalog/official-hook-packs.catalog.ts` e/ou `src/server/lilka/hooks/outbound/migration/dotagents-hooks.seed.ts` (registro/seed do `lilka-hooks`)

### Runtime de Mensagens / Ferramentas / Projeção
- `src/server/lilka/messages/outbound/adapters/tool-set-builder.adapter.ts` e `acp-workspace-bridge.ts` (entregar `context.append` produzido por `tool_calling_before` ao modelo)
- `src/server/lilka/messages/domain/services/mid-generation-compaction.service.ts` (propagar `agentId`/`conversationId` em `context_compression_after`)
- `src/server/lilka/models/application/services/dotagents-runtime-context.factory.ts` (popular `subprojects` e `userName` no `DotAgentsContext`)
- `src/server/lilka/agents/outbound/seed/global-default-agent.seed.ts` e `project-lilkagent.seed.service.ts` (vincular `hook_pack: lilka-hooks` ao `lilkagent`)
- `src/server/shared/portable/portable-resource.codecs.ts` e `portable-resource.schemas.ts` (preservar `hook_pack` na projeção de `agent.md`)

### Testes existentes a manter verdes (regressão)
- `test/integration/server/lilka/promoted-from-unit/hooks/dotagents-ts-hooks.integration.test.ts` (atenção: asserta `beforeInstall.map((pack) => pack.slug)` em `listOfficialHookPacks`!)
- `test/unit/server/lilka/modules/hooks/harness-hooks-enforcement.test.ts`
- `test/unit/server/lilka/modules/hooks/dotagents-ts-hook-executor.trace.test.ts`
- `test/unit/server/shared/dotagents/dotagents-plural-migration.test.ts`
- `test/unit/server/lilka/modules/memories/memory-runtime-and-storage.test.ts`

---

## 7. Decisões em Aberto para Alinhar antes do `plan.md`

1. **Conflito `.agents/memory/` vs `.agents/memories/`:** O código atual do Lilka executa `migrateDotAgentsPluralDirs()` que move `.agents/memory/` → `.agents/memories/`. Devemos:
   - *(A)* Seguir estritamente `.agents/memory/` no `lilka-hooks` e proteger `.agents/memory/` contra renomeação automática quando contiver a estrutura do `lilka-hooks` (`BRIEF.md`, `facts/*.txt`, etc.) — ou desativar a migração automática `memory -> memories`?
   - *(B)* Usar `.agents/memories/` para manter compatibilidade com o `NativeMemoryProjectionService` e UI atual?
2. **Relação entre `lilka-hooks` e os hooks legados (`default-safety`, `DotAgentsMemoryHookRuntime`, `ProjectHookDefaultsService`):**
   - Ao vincular `lilka-hooks` como `hook_pack` padrão do `lilkagent`, devemos incluir ou manter `default-safety` separado, e desabilitar/evitar duplicidade com os hooks legados de memória (`DotAgentsMemoryHookRuntime` / `ProjectHookDefaultsService` `lilkagent-chronicles-retrieval-default` e `lilkagent-memory-extraction-*`) quando `lilka-hooks` estiver ativo?
3. **Motor de extração/consolidação nos hooks (`facts` e consolidação):**
   - Os hooks `async` de extração esparsa e consolidação devem usar `ctx.supportModel ?? ctx.model` (quando disponível, com fallback determinístico quando indisponível em testes/offline), sem criar agentes ocultos no banco?
4. **Superfície de acionamento do `import-memory`:**
   - Expor via script/serviço acionável por **tRPC + CLI (`lilka import-memory`) + tool sob demanda do `lilkagent`** (todos chamando o mesmo módulo determinístico), ou apenas script + tRPC?
