# Épico 05 — Unificação ACP como provedor + opções dinâmicas

> Épico de arquitetura, alto risco. **Decisão de produto CONFIRMADA pelo usuário em 2026-07-09:**
> vamos mudar o contrato hoje descrito em `AGENTS.md`/skill `lilka-memory-improvement-workflow`.
>
> Novo contrato confirmado:
> - O ACP passa a **receber memory context do Lilka** (hoje pulado no ramo ACP).
> - **Modelo**: só se o próprio ACP expuser seleção de modelo — e nesse caso o valor vem dos
>   **campos personalizados do ACP** (opções dinâmicas da CHANGE B), **nunca** do seletor de
>   modelo/provider do Lilka (`ModelEntity`/`ProviderEntity`). Ou seja, para agentes com backend ACP,
>   não existe "modelo do Lilka" — existe, no máximo, "modelo como opção dinâmica do ACP".
> - Atualizar `AGENTS.md` + a skill como parte do épico (task 05A-T8) documentando esse contrato.

## Contexto / diagnóstico

### Modelo atual

- Discriminador: `AgentType` = `internal | acp | system`
  (`src/server/shared/enums/agents/agent-type.enum.ts`).
- Tabela única `AgentEntity` mistura campos internos (LLM) e ACP:
  `src/server/lilka/agents/domain/entities/agent.entity.ts:21-58`
  (`type`, `systemPrompt`, `acpCommand`, `acpArgs`, `acpEnv`, `model`, `fallbackModelIds`, params...).
- "ACP-ness" derivada de `type === ACP` e/ou `Boolean(acpCommand)`. Helper cliente
  `isAcpAgent`: `features/agents/agentPresentation.ts:14-24`.
- Normalização mutuamente exclusiva (o bloqueio central): ao virar ACP, o Lilka APAGA
  `model`/`fallbackModelIds` e filtra tools:
  `create-agent.use-case.ts:36-48` e `update-agent.use-case.ts:38-52`
  (filtro: `acp-tool-permission-filter.service.ts`).

### Execução (seam)

- Chat: `generate-conversation-stream.use-case.ts:138-209` bifurca `isAcpAgent`.
  Memory context só é construído no ramo NÃO-ACP (`:143`). No ramo ACP passa `skills`+`permittedMcps`,
  não `model`/params/context.
- Tasks/agências: mesma estrutura em `generate-task-step-message.use-case.ts:160-209`.
- Carregamento: `agent.adapter.ts:26-30` ("sem model só é permitido se ACP").
- Cliente JSON-RPC ACP: `acp-stream.adapter.ts` (handshake `initialize`→`session/new`→`session/prompt`).
  Spawn: `acp-process-manager.adapter.ts:21-33` (usa `acpCommand/acpArgs/acpEnv`).
- Já injeta hoje (tensão com AGENTS.md): `buildSystemPreamble` injeta `systemPrompt`+skills
  (`acp-stream.adapter.ts:154, 488-514`); capabilities fs/terminal derivadas das tools
  (`:455-464`). Memory NÃO é injetada; model/params NÃO são enviados.

### Opções por ACP hoje: praticamente inexistentes

- Resultado de `session/new` é descartado exceto `sessionId` (`acp-stream.adapter.ts:534-539`);
  `initialize` (`agentCapabilities`) e `modes`/`models` do ACP são ignorados.
- Não existem `session/set_mode`/`session/set_model` nem persistência de opções por ACP.
- Params "dinâmicos" atuais (`reasoningEffort`, `temperature`...) são do lado LLM (`ai.adapter.ts`),
  sem relação com ACP.

### UI de edição

- `AgentConfigView.tsx:131-161` (header, `isAcpAgent`), `ConfigTab.tsx:100-108, 334-392`
  (ramo ACP OU interno, nunca ambos), `NewAgentDialog.tsx:172-179, 289-301` (dropdown de tipo,
  payload mutuamente exclusivo `:230-247`). `SkillsTab.tsx` é compartilhada.

### Uso em tempo de chat

- `AgentPicker` só recebe `{id,name,description,emoji}` (`AgentPicker.tsx:8-21`) — nenhuma config
  vaza para o uso. Ou seja, "opções só na edição, não no uso" JÁ é satisfeito naturalmente.

## CHANGE A — ACP como provedor (agente sempre app-built)

Objetivo: `type` deixa de ser "natureza do agente" e vira seletor de backend de execução; o agente
(prompt/tools/skills/memory/params) é sempre cidadão de primeira classe, e o ACP é o provedor que o
executa.

Tasks:
- [ ] 05A-T1 Modelo de dados: introduzir "provedor de execução". Recomendado: nova entidade
      `AcpProviderEntity` (Cursor/Codex/... registrados, hospedando `command/args/env` e o descriptor
      de opções — ver CHANGE B) e um campo no agente (ex. `executionProvider: 'internal-ai' | 'acp'`
      + `acpProviderId`). Migração dos agentes ACP existentes (`acpCommand/...` → provider).
- [ ] 05A-T2 Remover a normalização mutuamente exclusiva (`create/update-agent.use-case`) para que o
      agente possa manter tools/skills/memory sempre, mas **manter a exclusão de `model`/
      `fallbackModelIds` (Lilka) quando o backend for ACP** — para ACP, "modelo" só existe como
      opção dinâmica do próprio ACP (CHANGE B), nunca como `ModelEntity` do Lilka.
- [ ] 05A-T3 Ajustar o seam de execução (chat e task) para bifurcar por `executionProvider`:
      - Memory context: construir e injetar **sempre**, inclusive no ramo ACP (remover o `if (!isAcpAgent)`
        de `generate-conversation-stream.use-case.ts:143` / equivalente em task-step).
      - Model: no ramo ACP, não usar `agent.model`; se o descriptor do ACP (CHANGE B) expuser opção de
        modelo, enviar o valor escolhido via `session/new`/`session/set_model` (não via `AiContract`).
- [ ] 05A-T4 Revisar `agent.adapter.ts` (regra "model obrigatório se não-ACP" permanece válida, já
      que ACP continua sem `ModelEntity` do Lilka).
- [ ] 05A-T5 UI: `NewAgentDialog`/`ConfigTab` deixam de ter dois ramos exclusivos → seletor de
      provedor + campos comuns sempre visíveis. Rever `agentPresentation.ts` e `AgentsSidebar`
      (categoria "acp" some/muda).
- [ ] 05A-T6 Export/import marketplace: `project-snapshot.schema.ts`, `build-project-snapshot`,
      `import-marketplace-package` acompanham o novo modelo.
- [ ] 05A-T7 Definir tratamento dos agentes `SYSTEM` (Memory/Improvement Managers) no novo eixo.
- [ ] 05A-T8 Atualizar `AGENTS.md` + skill `lilka-memory-improvement-workflow` com o novo contrato.

## CHANGE B — opções dinâmicas por ACP (só na edição)

Objetivo: cada ACP expõe seu próprio conjunto de opções (Cursor: model, effort, mode, context
window, thinking; Codex: menos), carregadas dinamicamente e configuradas na tela de edição do agente.

Tasks:
- [ ] 05B-T1 Descoberta de capacidades: método novo em `acp-stream.adapter.ts`/`acp-process-manager`
      que faz spawn + `initialize` (lê `agentCapabilities`) + `session/new` (lê `modes.availableModes`,
      `models`) e devolve um descriptor de opções (inclui, quando existir, a opção "modelo" como mais
      um campo dinâmico — não como `ModelEntity` do Lilka). Nova query tRPC (AgentRouter ou novo
      router de ACP providers).
- [ ] 05B-T2 Armazenamento: campo `acpOptions: JSON` no agente (valores escolhidos), validado contra
      o descriptor do provedor. Schema dinâmico (não colunas fixas). Se o descriptor incluir "modelo",
      ele vive dentro desse JSON, não em `agent.model`/`agent.modelId`.
- [ ] 05B-T3 Aplicação no runtime: enviar `mode`/opções (e `model`, se o ACP expuser) no `session/new`
      e implementar `session/set_mode`/`session/set_model` conforme as opções salvas
      (`acp-stream.adapter.ts`). Confirmar que o memory context (05A-T3) é injetado no prompt/preâmbulo
      independentemente dessas opções.
- [ ] 05B-T4 UI dinâmica: no `ConfigTab` (ramo ACP), renderizar dropdowns gerados a partir do
      descriptor retornado pela descoberta (não hardcoded) — incluindo o dropdown de modelo quando o
      ACP expuser um, deixando claro na UI que é "modelo do ACP", não o seletor de modelo do Lilka.
- [ ] 05B-T5 Confirmar que nada vaza para o tempo de uso (AgentPicker/ChatComposer já OK — sem mudança).

Dependência: CHANGE B fica muito mais limpa DEPOIS da CHANGE A (as opções pertencem ao "provedor ACP"
como entidade).

## Testes

- [ ] Unit: create/update de agente permitindo backend ACP + model/tools coexistindo (pós-A).
- [ ] Unit: mapper de descoberta ACP → descriptor de opções.
- [ ] Integração: `session/new` recebendo `model`/`mode`; `set_mode`/`set_model` chamados.
- [ ] Unit (RTL) `ConfigTab`: dropdowns dinâmicos renderizam a partir do descriptor.
- [ ] Migração: agentes ACP existentes migram sem perda; smoke em `~/.lilka/lilka.db`.
- [ ] Regressão: execução de agente interno inalterada.

## Validações

- [ ] `bunx biome check`; regenerar tRPC (routers/DTOs novos).
- [ ] Verificar `agent_entity.systemPrompt`/novos campos no SQLite (source vs runtime persistido).
- [ ] Smoke real com um ACP (ex. Cursor) para confirmar descoberta e aplicação de opções.
- [ ] Confirmar que o AgentPicker (uso) não expõe as opções.

## Revisões

- [ ] Revisar todos os pontos de bifurcação por `type`/`acpCommand` (inventário abaixo).
- [ ] Revisar coerência do novo contrato com a política de memória/injeção.

### Inventário de pontos de ramificação (servidor)

- `generate-conversation-stream.use-case.ts:138,143,182`
- `generate-task-step-message.use-case.ts:160,162`
- `create-agent.use-case.ts:37,42`, `update-agent.use-case.ts:41,46`
- `agent.adapter.ts:26`, `acp-process-manager.adapter.ts:22`
- `agent.dto.ts:28,29,51,88,153` (+ mapper)
- `build-project-snapshot.use-case.ts:146`, `project-snapshot.schema.ts:151,153`
- `import-marketplace-package.use-case.ts:169`
- seeds SYSTEM: `memory-manager-agent.seed.ts:34,52`, `improvement-manager-agent.seed.ts:35,53`

## Riscos / Decisões

1. **RESOLVIDO** — Conflito com `AGENTS.md`/skill: decisão confirmada, contrato muda (memory sim,
   model só via campos do próprio ACP). Falta apenas a execução de 05A-T8 (atualizar os documentos).
2. **RESOLVIDO** — Escopo do que o Lilka injeta no ACP: prompt + skills (já hoje) + memory (novo) +
   tools/permissions (já hoje) + model/params **nunca** do Lilka (só via opções dinâmicas do próprio
   ACP, quando existirem).
3. Migração de dados dos agentes ACP existentes é obrigatória e precisa de plano de rollback.
4. Pendente de definição na execução: nome/local exato do novo campo/entidade de "opções do ACP"
   (05A-T1/05B-T2) e se o descriptor de "modelo do ACP" precisa de normalização especial para não
   ser confundido com `agent.model` em telas/relatórios que hoje assumem `ModelEntity`.
