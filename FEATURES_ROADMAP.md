# Features Roadmap — Análise de Escopo

## Features que Fazem Sentido Adicionar

### 1. Prompt Library & Versioning

**O que seria:** Um módulo para criar, versionar, testar e iterar prompts independentemente dos agentes. O dev escreve prompts, testa com diferentes inputs, compara resultados, e depois aplica no agente.

**Por que faz sentido:**
- Prompts são o asset mais importante de quem trabalha com AI e não existe um lugar dedicado para gerenciá-los
- Atualmente o prompt está acoplado ao agente — se você quer testar uma variação, precisa editar o agente
- Um versionamento de prompts permite A/B testing, rollback, e refinamento iterativo
- É o "code" dos agentes — deveria ter o mesmo cuidado que source code

**Complexidade:** Média. Entity de prompt com versões, UI de edição com diff, playground para testar.

---

### 2. Agent Playground (Side-by-Side Testing)

**O que seria:** Uma interface onde o dev envia o mesmo input para 2-3 agentes (ou o mesmo agente com modelos diferentes) e compara os outputs lado a lado. Métricas de latência, tokens, e qualidade.

**Por que faz sentido:**
- Escolher o modelo certo é uma decisão constante — o dev precisa comparar
- Sem isso, o dev testa manualmente em conversas separadas e perde contexto
- É a feature que todo dev que trabalha com LLMs quer e não encontra em IDEs tradicionais
- Combina naturalmente com o sistema de agents/models que já existe

**Complexidade:** Média. UI de painel split, execução paralela, formatação de diff de outputs.

---

### 3. Context / Knowledge Base Management

**O que seria:** Um sistema para indexar documentos, código, e dados persistentes que agentes podem consultar via RAG (Retrieval Augmented Generation). O dev faz upload de docs, aponta para diretórios, ou cola texto — e os agentes passam a ter esse conhecimento disponível.

**Por que faz sentido:**
- Memories guardam contexto de conversas, mas não documentos/knowledge arbitrário
- Todo projeto real tem docs, specs, runbooks que os agentes precisam conhecer
- É o diferencial entre "AI genérica" e "AI que conhece meu projeto"
- Integraria naturalmente com MCPs para buscar knowledge em fontes externas
- A competição (Cursor, Windsurf) já oferece isso — é table stakes

**Complexidade:** Alta. Precisa de embedding, storage vetorial, indexação, e retrieval no pipeline do agent.

---

### 4. Run Cost Estimation & Budget Controls

**O que seria:** Antes de executar uma agency task, mostrar estimativa de custo (baseada em modelo, steps, e tokens estimados). Permitir definir limites de gasto por agente, por agency, ou por período.

**Por que faz sentido:**
- Agencies multi-step podem gastar muito sem o dev perceber
- Para uso comercial/team, controle de custos é essencial
- Dá confiança para o dev executar agencies complexas sem medo de "bill shock"
- Stripe já está integrado — pode expandir para metering real

**Complexidade:** Média. Precisa de estimativa de tokens por step, preços por modelo, e UI de budget.

---

### 5. Execution Replay & Debug

**O que seria:** Quando uma task/agency falha ou produz resultado ruim, poder re-executar cada step individualmente, inspecionar o contexto exato que o LLM recebeu (system prompt + messages + tools disponíveis), e entender por que tomou aquela decisão.

**Por que faz sentido:**
- A filosofia do produto é "AI behavior as inspectable work"
- Hoje se pode ver input/output de steps, mas não o contexto completo enviado ao modelo
- Debug de agents é o maior pain point — saber exatamente o que o modelo "viu"
- Permite refinamento iterativo: "ah, ele falhou porque não tinha tool X disponível"

**Complexidade:** Média. Persistir o request completo enviado ao LLM, UI de inspeção.

---

## Inventário Atual de Tools (baseline)

Antes de planejar novas features, o catálogo **já existente** em `ToolRegistryAdapter` + `LilkaToolsOrchestrator` cobre muito do que benchmarks como oh-my-pi listam — mas com qualidade/descrição desigual e lacunas pontuais em **edição de código** e **code intelligence para agentes**.

### System tools (`tools/outbound/tools/system/`)

| Grupo | Tools | Notas |
|---|---|---|
| **Filesystem — read** | `file_read`, `file_read_range`, `file_line_count`, `file_stat`, `file_diff`, `file_list`, `dir_list` | `file_read_range` já cobre leitura por linhas; não existe equivalente de **write por range** |
| **Filesystem — write** | `file_write`, `file_create`, `file_append`, `file_replace_text` | `file_replace_text` substitui **todas** as ocorrências — frágil para código |
| **Filesystem — ops** | `file_delete`, `file_move`, `file_copy`, `file_rename`, `file_search`, `file_find`, `dir_create` | `file_search` faz match exato lendo arquivos recursivamente; `GrepFileSearchAdapter` (grep -rn) existe no módulo filesystem mas **não está ligado** a nenhuma tool |
| **Git** | 20+ tools (`git_status`, `git_diff`, `git_commit`, branches, remotes, stash, tags, clone…) | Cobertura forte; equivalente parcial ao `github` do oh-my-pi via shell/MCP |
| **Shell** | `run_shell` | PTY, timeout, background via `blocking: false` |
| **AI / coordenação** | `spawn_subagent`, `spawn_subagent_team`, `check_process`, `await_process` | Background jobs parciais; sem `todo`/`ask` estruturados como tools |
| **Computer use** | `computer_screenshot`, `computer_click`, …, `computer_get_accessibility_tree` | Automação de desktop nativa — abordagem diferente do `browser` headless do oh-my-pi |
| **General** | `http_request`, `calculate`, `json_parse` | — |
| **Discovery** | `search_tools`, `execute_tool`, `find_mcp`, `execute_mcp` | Proxies runtime; não persistidos no DB |

### Workspace tools (`tools/outbound/tools/lilka/`)

Agents, agencies, steps, tasks, projects, skills, MCPs, memories, triggers, commands, conversations, models — CRUD e execução do próprio Lilka. Memory tools (`query_memories`, `create_memory`, …) já cobrem o papel de `retain`/`recall`/`reflect` do oh-my-pi, com escopo mais rico (MemPalace + profiles).

### O que **não** existe hoje (lacunas reais)

| Lacuna | Impacto |
|---|---|
| Edição por range/hashline | Agentes dependem de `file_replace_text` ou rewrite total via `file_write` |
| `ast_grep` / `ast_edit` | Refactors semânticos impossíveis de forma confiável |
| `project_structure` | Só `dir_list`/`file_list` flat; sem mapa de imports/exports/deps |
| LSP exposto ao agente | `LspAdapter` alimenta o **editor** via tRPC subscription; zero tools LSP |
| DAP | Inexistente |
| Search robusto como tool | Infra grep existe; tool exposta é naive |
| Preview/resolve de edits | Sem fila de preview antes de apply |
| Recordings → agente | Backend + UI de gravação existem; sem picker/anexo em chat ou agency task |

---

### 6. Project Recordings → Agent Attachments

**O que seria:** Fechar o loop entre gravações de projeto e agentes. Hoje `ProjectRecordingsView` já grava, lista e reproduz vídeos; `LocalAttachmentResolverService` já resolve arquivos locais por path para modelos com suporte nativo (vídeo/imagem) ou fallback textual.

**Estado atual:**
- ✅ `RecordingEntity`, CRUD, storage em `/api/recordings/{projectId}/{filename}`
- ✅ Chat/Cowork: composer com attachments (`useAttachments`, upload por path)
- ✅ Pipeline de step: `GenerateTaskStepMessageUseCase` aceita `attachments?: { path }[]`
- ❌ `AgencyTaskCreateForm` só envia `input` texto — sem attachments
- ❌ `TaskEntity` não persiste attachments; task execution não propaga anexos ao primeiro step
- ❌ Sem picker de recordings existentes no composer

**Por que faz sentido:**
- Bugs visuais, demos e regressões de UI são contexto que texto não captura
- A infra de attachment já existe — é integração de produto, não greenfield

**Escopo mínimo:**
1. Picker "Anexar gravação" no chat composer e no form de agency task
2. Resolver path do recording → `{ path }` compatível com `LocalAttachmentResolverService`
3. Estender `createTask` / `TaskEntity` (ou pass-through no execute) para anexos no input do step inicial
4. Validar delivery `native` vs `text` para modelos sem modality de vídeo

**Fora de escopo (P3):** transcrição automática de vídeo.

**Complexidade:** Média.

---

### 7. Code Operations Tools (epic única)

**O que seria:** Uma única iniciativa de engenharia para elevar as tools de código do Lilka — unificando hashline edits, AST, estrutura de projeto e melhorias de search — em vez de features separadas que competem pelo mesmo módulo (`filesystem` group, `FileWriteToolsProvider`, prompts de agente).

**Por que faz sentido:**
- O catálogo base **já existe** (read/write/git/shell); o gargalo não é "faltam 40 tools", e sim **qualidade e precisão** das operações de código
- Hashline, AST e project structure compartilham infra (validação de path, preview, output legível para LLM, testes e2e em `filesystem.e2e.test.ts`)
- oh-my-pi é referência de **design de edit/search**, não checklist de copy-paste — Lilka já tem git completo, memory rico, subagents e computer use

**Como integrar (padrão técnico):**

```
src/server/lilka/tools/outbound/tools/system/code/
├── hashline-edit.tools.ts      # file_edit_range
├── ast.tools.ts                # ast_grep, ast_edit (via ast-grep CLI ou lib)
├── project-structure.tools.ts  # project_structure
└── search.tools.ts             # file_grep (wrap GrepFileSearchAdapter)
```

1. **Provider(s)** registrados em `ToolRegistryAdapter` (ou sub-provider `CodeToolsProvider`)
2. **Sync** via `ToolMetadataSyncSeed` → grupo `filesystem` ou novo grupo `code`
3. **Permissões** default em `WorkspaceToolsPermissionsSeed` para agentes de código
4. **Prompts** em `agent-system.prompts.ts`: hierarquia clara — `file_edit_range` > `ast_edit` > `file_replace_text` > `file_write`
5. **Testes** unit + e2e por tool; ast-grep como dependência opcional/binário empacotado

**Entregas dentro da epic (ordem sugerida):**

| # | Entrega | Descrição | Depende de |
|---|---|---|---|
| 7.1 | `file_grep` | Regex/recursivo via `GrepFileSearchAdapter` existente; deprecar mentalmente `file_search` naive | — |
| 7.2 | `file_edit_range` | Write por linha:coluna + content-hash + stale recovery; complementa `file_read_range` | — |
| 7.3 | `project_structure` | Mapa shallow: tree recursiva opcional, exports/imports por linguagem (TS via ts-morph ou LSP symbols), package boundaries | 7.1 útil |
| 7.4 | `ast_grep` | Queries estruturais tree-sitter | binário ast-grep |
| 7.5 | `ast_edit` | Rewrite com **preview obrigatório** antes de apply | 7.4 |
| 7.6 | Hardening | Ajustar descriptions de tools existentes; marcar `file_replace_text` como fallback; docs em `TOOLS.md` | 7.1–7.2 |

**Relação com tools existentes (não duplicar):**

| oh-my-pi | Lilka hoje | Ação nesta epic |
|---|---|---|
| `read` | `file_read`, `file_read_range`, `file_stat` | Manter; melhorar cross-references nos descriptions |
| `write` | `file_write`, `file_create`, `file_append` | Manter |
| `edit` (hashline) | `file_replace_text` only | **Adicionar** `file_edit_range` |
| `search` | `file_search` (weak) + `run_shell rg` | **Adicionar** `file_grep`; manter shell como escape hatch |
| `find` | `file_find` (substring) | Manter; considerar glob no futuro |
| `ast_grep` / `ast_edit` | — | **Adicionar** |
| `lsp` | Editor only (feature 8) | Fora desta epic |
| `debug` | — | Fora desta epic (feature 9) |

**Complexidade:** Alta no conjunto; **7.1 + 7.2** são Média e entregam valor imediato. **7.4 + 7.5** são o bulk do esforço.

---

### 8. LSP Tools for Agents

**O que seria:** Ponte entre o `LspAdapter` existente (TS/JS/Python/Rust, usado pelo editor Code via `lspRouter.subscribeLsp`) e tools operacionais para agentes.

**Estado atual:**
- ✅ Processos LSP managed, strategies por linguagem, subscription tRPC para UI
- ❌ Nenhuma tool em `ToolRegistryAdapter` chama LSP
- ❌ Agente não recebe diagnostics após editar arquivo

**Por que faz sentido (e por que é feature separada da 7):**
- LSP é **serviço de longa duração** (process spawn, cache, rootPath) — integração diferente de ast-grep ou hashline
- Complementa a epic 7: hashline/AST editam texto/estrutura; LSP valida tipos/imports/diagnostics

**Escopo mínimo:**
- Tools: `lsp_diagnostics`, `lsp_document_symbols`, `lsp_definition`, `lsp_references`
- Shared session manager reutilizando `LspAdapter` (evitar N processos por tool call)
- Hook opcional pós-`file_edit_range`/`file_write`: injetar resumo de erros no turno seguinte
- Respeitar workspace root do projeto ativo + `toolCallPermissions`

**Complexidade:** Média.

---

### 9. Debugger Adapter Protocol (DAP) for Agents

**O que seria:** Runtime debugging para agentes — breakpoints, step, stack, variables — via DAP. Referência: oh-my-pi `debug` tool; Agent Pi.

**Estado atual:** Inexistente. `run_shell` permite debug manual (node --inspect, pdb) mas sem estrutura para LLM.

**Por que faz sentido (e por que é separado de 7 e 8):**
- DAP exige gerenciamento de processo **em execução**, sessões, timeouts — escopo distinto de edit/search (7) e análise estática (8)
- Complementa Execution Replay (feature 5): replay = o que o agente fez; DAP = o que o código fez ao rodar

**Escopo mínimo:**
- Módulo `debug/` espelhando pattern LSP: `DapAdapter` + strategies Node/Python
- Tool `debug_session` com subcomandos ou params: attach, setBreakpoint, continue, stepIn/Over/Out, evaluate, stackTrace, scopes
- Output JSON compacto para LLM

**Complexidade:** Alta. MVP: Node/TS + Python apenas.

---

## Priorização Sugerida

| Prioridade | Feature | Impacto | Esforço |
|---|---|---|---|
| P0 | Context / Knowledge Base | Alto — table stakes | Alto |
| P1 | Agent Playground | Alto — decisão de modelo | Médio |
| P1 | Execution Replay & Debug | Alto — filosofia do produto | Médio |
| P1 | Code Operations Tools — 7.1 + 7.2 (`file_grep`, `file_edit_range`) | Alto — edição/search confiáveis | Médio |
| P1 | LSP Tools for Agents | Alto — feedback pós-edição | Médio |
| P2 | Code Operations Tools — 7.3–7.6 (structure, AST, hardening) | Alto — refactors semânticos | Alto |
| P2 | Run Cost Estimation | Médio — confiança para executar | Médio |
| P2 | Prompt Library & Versioning | Médio — gestão de assets | Médio |
| P2 | Project Recordings → Attachments | Médio — contexto visual | Médio |
| P2 | Structured Output Validation | Médio — reliability | Baixo |
| P3 | Debugger Adapter Protocol (DAP) | Médio — debugging runtime | Alto |
| P3 | Agent Templates / Starter Kits | Médio — onboarding | Baixo |
| P3 | Workspace Sync | Médio — multi-device | Alto |

### Fora do roadmap imediato (já coberto ou via MCP/skills)

| Capability | Cobertura Lilka |
|---|---|
| Git / repo ops | 20+ git tools nativas |
| Memory retain/recall/reflect | Memory Manager + 6 workspace tools |
| Subagents / parallel work | `spawn_subagent`, `spawn_subagent_team` |
| Browser automation | `computer_*` tools + MCP browser skills |
| Web search / GitHub API | MCP servers, skills, `run_shell gh` |
| Session checkpoint/rewind | Não first-party; memories parcialmente substituem |
| Structured `ask` / session `todo` | UX de chat; não tools dedicadas hoje |
