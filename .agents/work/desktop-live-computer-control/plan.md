# Plano de Execução: Handoff — Controle Composicional do Computador em Tempo Real (macOS)

> **Base técnica:** [profiling.md](./profiling.md)  
> **Plataforma alvo (v1):** macOS (Apple Silicon), com contratos desacoplados para futura expansão Windows/Linux  
> **Escopo de produto:** Quarta funcionalidade global do bloco desktop ambient (junto a **Transcribe**, **Annotate** e **Meetings**, fora de projeto de agente), operada por atalho global, Menu Bar Tray, `GlobalCapturesView` e `FloatingBarWindow`.  
> **Princípios arquiteturais:**
> - **Atuação externa resiliente:** toda leitura estruturada de apps/janelas/AX (`list_apps`, `list_windows`, `query`, `get_app_state`) e atuação de mouse/teclado (`click`, `perform_secondary_action`, `scroll`, `drag`, `type_text`, `press_key`, `set_value`, `select_text`) é delegada ao MCP **`open-computer-use`** (`ifuryst/open-codex-computer-use`), com roteamento preferencial para o `WorkBrowser` CDP quando o foco estiver no navegador interno do Lilka.
> - **Motor cognitivo composicional e agnóstico:** o usuário combina livremente **LLM**, **Image (Vision)**, **Decisions (System 1 / Jev)**, **Voice** e **Live (`any-to-any`)**; o `HandoffEngineComposer` monta dinamicamente a melhor topologia para as peças disponíveis e já nasce estruturalmente pronto para receber `Live` em sinergia com todas as demais peças.
> - **`Decisions` (Jev) como peça de primeira classe:** capaz de pilotar sozinho o loop AX em alta velocidade (`query` + `askMany` em 70–300 ms) ou atuar como co-processador de precisão, roteamento e segurança de `LLM`, `Image` e `Live`.
> - **Taxonomia alinhada ao Hugging Face:** novo slot global **`live`** em `Console › Models › Padrões` mapeado para `pipeline_tag: "any-to-any"` e modelos omnimodais/realtime, sem criar um slot específico de computer use.
> - **Saída desacoplada e foco preservado:** resposta configurável em `text` (default), `silent` ou `voice`, mantendo `FloatingBarWindow` não-ativante e `DrawingOverlayWindow` invisível à captura (`setContentProtection(true)`).

---

## Arquitetura de Referência

```mermaid
flowchart LR
    subgraph NATIVE["lilka-ambient-native (Rust NAPI + Swift)"]
        HTAP["CGEventTap Teclado\nAtalho Handoff + Esc"]
        MTAP["CGEventTap Passivo\nMouse Kill-Switch (<20ms)"]
        MIC["cpal Mic 16kHz\nPTT/Toggle -> VAD"]
        SCR["LiveFrameBridge.swift\nSCStream RAM + scene_diff + OCR"]
    end

    subgraph ELEC["Electron Main & Janelas Efêmeras"]
        TRAY["AmbientMenuTray\n(4º item: Handoff)"]
        HCTL["HandoffDesktopController\n(WS Loopback Client)"]
        FBAR["FloatingBarWindow\n(Texto/Confirm/Stop)"]
        OVL["DrawingOverlayWindow\n(Cursor Virtual/Guia/Tinta)"]
    end

    subgraph NEST["NestJS Server (HandoffModule — Hexagonal)"]
        WS["HandoffWsGateway\n(Fastify WS Loopback)"]
        BUS["HandoffSessionBus\n(Eventos Hex Timestampados)"]
        COMP["HandoffEngineComposer\n(Monta Topologia Dinâmica)"]
        CAN["CanonicalComposableBrain\n(Decisions / LLM / Image / Voice)"]
        LIVE["LiveStreamBrain Port\n(Adaptador any-to-any WS)"]
        SAFE["HandoffSafetyService\n(Regras 0ms + Decisions S1)"]
        PLAY["HandoffPlaybookService\n(SQLite por bundleId)"]
        PORT["DesktopControlPort\n(MCP + WorkBrowser CDP)"]
    end

    subgraph EXT["Execução Desktop & Modelos"]
        MCP["MCP open-computer-use\n(Stdio/HTTP Persistente)"]
        MOD["DotAgentsRuntimeContextFactory\n(Cloud / MLX / Ollama / Jev / Live)"]
    end

    HTAP --> HCTL
    MTAP --> HCTL
    MIC --> HCTL
    SCR --> HCTL
    TRAY --> HCTL
    HCTL --> FBAR
    HCTL --> OVL
    HCTL <-->|WS Loopback| WS
    WS --> BUS
    BUS --> COMP
    COMP --> CAN
    COMP --> LIVE
    CAN --> SAFE
    LIVE --> SAFE
    CAN --> PLAY
    SAFE --> PORT
    PORT --> MCP
    CAN --> MOD
    LIVE --> MOD
```

---

## Fase 1 — Taxonomia Global `live` (`any-to-any`) & Adaptador MCP `open-computer-use`

### Objetivo
Introduzir a capacidade e o slot global **`live`** alinhados ao padrão `any-to-any` do Hugging Face no catálogo de modelos do Lilka, e estabelecer a camada de abstração `DesktopControlPort` conectada de forma persistente e verificada ao MCP **`open-computer-use`**.

### Entregas Técnicas

#### 1.1 Capacidade & Slot Global `live` (`any-to-any`, padrão Hugging Face)
- **`src/shared/models/model-capabilities.ts`:**
  - Adicionar `'live'` em `MODEL_CAPABILITIES`.
  - Em `resolveModelCapabilities(model)`: atribuir `'live'` quando `pipelineTag === 'any-to-any'`, quando o modelo combina entrada de áudio com imagem ou vídeo (`audio_input && (image_input || video_input)`), ou quando o nome/perfil corresponde a famílias realtime/omni (`gemini.*live`, `gpt-realtime`, `qwen.*omni`, `gemini.*native-audio`).
- **`src/shared/models/model-pipeline-tasks.ts`:**
  - Permitir `'audio'` opcional em `PROFILE_BY_TASK['any-to-any']` (`outputModalities: ['text', 'audio']` quando informado pelo upstream ou classificador, mantendo retrocompatibilidade com os testes existentes em `test/unit/shared/models/model-pipeline-tasks.test.ts`).
  - Mapear `SLOT_PIPELINE_TASKS.live = ['any-to-any']` e `SLOT_PRIMARY_PACK.live = 'ai'`.
- **`src/shared/models/capability-defaults.schema.ts`:**
  - Adicionar `'live'` em `CAPABILITY_MODEL_SLOTS`, `DefaultCapabilityModelsSchema` e `SLOT_REQUIRED_CAPABILITY` (`live: 'live'`).
  - Adicionar chave opcional `'live'` em `AGENT_CAPABILITY_MODEL_KEYS` e `AgentCapabilityModelsSchema` para simetria com a cascata de slots.
- **`src/server/lilka/models/outbound/seed/huggingface-catalog.helper.ts`:**
  - Incluir `'any-to-any'`, `'audio-text-to-text'` e `'video-text-to-text'` em `HF_MULTIMODAL_HUB_TASKS` para descoberta automática no Hugging Face Hub.
- **`src/server/lilka/models/domain/services/model-kind-classifier.ts`:**
  - Expandir `HYBRID_TEXT_AND_AUDIO_GEN_PATTERNS` para cobrir explicitamente `gemini[-_]?[\d.]*[-_]?live` e variantes `omni` com `pipelineTag: 'any-to-any'`.
- **`src/server/lilka/models/application/services/dotagents-runtime-context.factory.ts`:**
  - Expor resolvers globais fora de projeto para o Handoff:
    - `resolveGlobalDecisionsClient(signal?)`
    - `resolveGlobalLiveClient(options?)` (retorna `{ client, modelId, modelName, providerName, baseUrl, apiKey, realtimeProtocol }` detectando `'gemini_live_ws' | 'openai_realtime_ws' | 'omni_http'`)
    - `resolveGlobalAudioClient(options?)` (TTS opcional via `audioGeneration`)
    - `resolveGlobalPrimaryTextClient(modelRef?, options?)` (para o slot `llm` do Handoff).
- **UI de Modelos (`Console › Models › Padrões`):**
  - Atualizar `src/client/lilka/features/console/modelPresentation.ts` (`CAPABILITY_CHIP_SPEC` com `'live'`), `src/client/lilka/features/console/views/SettingsView/tabs/DefaultCapabilityModelsPanel.tsx` (novo card `Live (any-to-any)` no grupo de mídia/cognição), `src/server/lilka/ambient-capture/application/services/ambient-settings.service.ts` (`getGlobalModelSlots` incluindo `live`, `decisions`, `audioGeneration`) e `src/client/lilka/i18n/{pt,en,es}.ts`.

#### 1.2 Fundação do `HandoffModule` & `DesktopControlPort` (MCP `open-computer-use`)
Criar estrutura hexagonal limpa em `src/server/lilka/handoff/` (respeitando todas as regras de `dependency-cruiser.cjs` — `domain/` sem imports de `inbound/`, `outbound/` ou outros módulos):
- **`src/shared/models/handoff.schema.ts`:**
  - Schemas Zod compartilhados para:
    - `HandoffConfigSchema`: `enabled`, `hotkey` (default `⌃ Space` / configurável), `voiceInputMode: 'ptt' | 'toggle' | 'vad'`, `outputMode: 'text' | 'silent' | 'voice'`, `confirmationPolicy: 'strict' | 'balanced' | 'fast'`, `protectedBundleIds` (default `['com.1password.1password', 'com.agilebits.onepassword7', 'com.apple.keychainaccess', 'com.bitwarden.desktop']`), `mcpServerId` (UUID opcional de MCP já cadastrado ou comando gerenciado `open-computer-use`), e overrides por peça (`slots: { llm, image, decisions, voiceStt, voiceTts, live }` aceitando `'default' | 'disabled' | modelId`).
    - `HandoffActionSchema`: contrato canônico de ações (`list_apps`, `list_windows`, `query`, `get_app_state`, `click`, `secondary_click`, `scroll`, `drag`, `type_text`, `press_key`, `set_value`, `select_text`, `guide_highlight`, `work_browser_action`, `wait_settle`, `ask_user`, `done`).
    - `HandoffEventSchema` e `HandoffTopologySchema`.
- **`src/server/lilka/handoff/domain/contracts/desktop-control.port.ts`:**
  - Interface limpa `DesktopControlPort` mapeando 1:1 para as primitivas do `open-computer-use` (`listApps`, `listWindows`, `query`, `getAppState`, `click`, `performSecondaryAction`, `scroll`, `drag`, `typeText`, `pressKey`, `setValue`, `selectText`) + `getManagedServerPid(): number | null` + `probeHealth()`.
- **`src/server/lilka/handoff/outbound/adapters/open-computer-use-mcp.adapter.ts`:**
  - Conecta de forma persistente ao MCP `open-computer-use`:
    1. Se `mcpServerId` estiver configurado no `McpsModule`, reutiliza a conexão existente via `McpConnectionContract`.
    2. Caso contrário, gerencia um `Client` + `StdioClientTransport` dedicado (`ocu` se presente no `PATH`, fallback `npx -y open-computer-use`), expondo `transport.pid` para o filtro de kill-switch de mouse e reconectando automaticamente em caso de crash.
  - Aplica timeout curto por ação (**15 s** para ações de UI, **20 s** para `get_app_state` com screenshot) e cancelamento imediato via `AbortSignal` quando o usuário interrompe.
  - Normaliza respostas de texto/AX e imagens retornadas pelo MCP em `DesktopObservation` estruturado.
- **`src/server/lilka/handoff/outbound/adapters/work-browser-shortcut.adapter.ts`:**
  - Quando a janela ativa for o próprio Lilka com uma aba `WorkBrowser` aberta, delega ações web diretamente para a ponte CDP do Work Browser (reaproveitando `work-browser-bridge.json`).

### Critérios de Validação — Fase 1
- Testes unitários em `test/unit/shared/models/model-pipeline-tasks.test.ts` e `test/unit/server/lilka/models/domain/services/model-kind-classifier.test.ts` validando detecção e classificação da capacidade/slot `live` (`any-to-any`, `Qwen3-Omni`, `gemini-live`, `gpt-realtime`).
- Testes unitários em `test/unit/server/lilka/handoff/open-computer-use-mcp.adapter.test.ts` com MCP stdio mockado validando: mapeamento de todas as 12 tools do `open-computer-use`, timeout curto, cancelamento por `AbortSignal`, captura de `pid` e probe de saúde/TCC.
- `bun run typecheck && bun run lint && depcruise src --config src/infrastructure/repo/configs/dependency-cruiser.cjs` com zero erros.

---

## Fase 2 — Extensões Enxutas no `lilka-ambient-native`, Kill-Switch & Overlay do Handoff

### Objetivo
Adicionar ao addon nativo já empacotado (`lilka-ambient-native`) apenas as primitivas de baixa latência que o MCP externo não cobre — atalho global do Handoff, kill-switch humano por mouse físico, ring-buffer de frames `SCStream` com `scene_diff` estilo Hex em RAM — e preparar a `FloatingBarWindow` e a `DrawingOverlayWindow` no Electron.

### Entregas Técnicas

#### 2.1 Extensões em `src/infrastructure/native/ambient-capture/` (Orçamento alvo: `< 2.5 MiB` total, `strip = false`)
- **`src/hotkey_tap.rs`:**
  - Adicionar binding `handoff: Option<HotkeyBinding>` em `HotkeyConfig` (default `Control + Space`, `key_code: 0x31, control: true`).
  - Estados na `HotkeyStateMachine`:
    - `handoff_active: bool` (sincronizado via `set_hotkey_handoff_active(active)`).
    - Toque curto no atalho abre/encerra sessão Handoff; segurar atalho durante sessão ativa aciona Push-to-Talk de voz do Handoff (`handoff_ptt_start` / `handoff_ptt_stop`).
    - `Esc` durante sessão ativa: 1º `Esc` emite `handoff_interrupt_turn` (pausa/cancela ação em voo); 2º `Esc` em `< 700 ms` emite `handoff_stop` (encerra sessão).
- **`src/human_interrupt.rs`:**
  - Thread dedicado com `CGEventTapCreate` estritamente **passivo (`kCGEventTapOptionListenOnly`)** monitorando `MouseMoved`, `LeftMouseDown`, `RightMouseDown` (nunca filtra nem bloqueia eventos, preservando drag entre monitores/Spaces — invariante #1215 do Hex).
  - Expõe `start_human_interrupt_watch(ignored_pids: Vec<i32>)`, `update_human_interrupt_ignored_pids(pids: Vec<i32>)`, `set_actuation_window(active: bool)` e `stop_human_interrupt_watch()`.
  - Filtra eventos cujo `CGEventGetIntegerValueField(ev, kCGEventSourceUnixProcessID)` pertença aos PIDs do `open-computer-use` ou do Lilka; fora da janela de atuação (ou se houver deslocamento físico contínuo > 24 px em 120 ms / clique físico com PID ≠ MCP), dispara evento `human_mouse_interrupt` em `< 20 ms` drenado na mesma fila de eventos de baixa latência.
- **`swift/LiveFrameBridge.swift` + `src/live_screen.rs` + `build.rs`:**
  - Linkar framework público `Vision` em `build.rs` e compilar `LiveFrameBridge.swift` no mesmo módulo `LilkaSwiftBridges`.
  - Mantém um `SCStream` em RAM (10 FPS interno, `queueDepth: 2`, drop-frame imediato, `excludingApplications: [lilkaPid]`) sem gravar arquivo em disco.
  - Em cada frame completo, calcula thumbnail de luminância `64×36` e `scene_diff` em blocos `8×6` (reaproveitando o algoritmo de `visual_capture.rs`, `< 2 ms`).
  - Expõe para NAPI:
    - `start_live_screen_watch(display_id?: u32, exclude_pid?: i32)` / `stop_live_screen_watch()`
    - `poll_live_scene_state_json()` → `{ frameSeq, timestampMs, sceneDiffFromBaseline, settledMs, displayBounds, scaleFactor }`
    - `grab_live_frame_jpeg_json(max_width?: u32, quality?: u32, crop_norm?: [f32; 4])` → JPEG base64 + `bounds` exatos em `< 30 ms`, com opção de crop 1:1 para zoom em telas 4K!
    - `ocr_live_frame_json(crop_norm?: [f32; 4])` → usa `VNRecognizeTextRequest` (Apple Vision nativo, ~50 ms, zero peso de modelo!) retornando textos + bounding boxes normalizados para fallback instantâneo em canvas/PDFs.
- **`src/lib.rs` & `src/server/lilka/ambient-capture/outbound/ambient-native.loader.ts`:**
  - Exportar e tipar as novas funções NAPI mantendo retrocompatibilidade total com Dictation, Annotate e Meetings.

#### 2.2 Electron Main, Floating Bar & Overlay de Confiança
- **`src/client/lilka/electron/ambient/hotkey-dispatch.ts`:**
  - Adicionar mapeamento explícito de `handoff_toggle`, `handoff_ptt_start`, `handoff_ptt_stop`, `handoff_interrupt_turn`, `handoff_stop`, `human_mouse_interrupt` (coberto por teste de contrato com os literais de `hotkey_tap.rs`).
- **`src/client/lilka/electron/ambient/handoff-controller.ts`:**
  - Instanciado junto ao `AmbientDesktopController` em `src/client/lilka/electron/main.ts`.
  - Mantém cliente WebSocket loopback autenticado para `/ws/handoff` no servidor NestJS.
  - Orquestra o "corpo" no processo GUI do Electron: inicia/para `live_screen_watch`, `human_interrupt_watch` (atualizando PIDs do MCP recebidos do backend), microfone PTT/Toggle, timer de eventos `scene_diff` (notificando o backend quando a tela muda ou assenta após ação — padrão Hex!), e roteia comandos visuais para `FloatingBarWindow` e `DrawingOverlayWindow`.
- **`src/client/lilka/electron/ambient/tray.ts`:**
  - Adicionar 4º item no menu principal: `Handoff — Controle ao Vivo (⌃ Space)`.
- **`src/client/lilka/electron/ambient/floating-bar.ts` + `src/client/lilka/features/ambient-capture/HandoffFloatingPanel.tsx`:**
  - Novos modos em `FloatingBarMode`: `handoff_ready`, `handoff_listening`, `handoff_acting`, `handoff_confirm`, `handoff_paused`.
  - Layout compacto (ex.: `380 × 116 px` no modo `text`, `220 × 52 px` no modo `silent`, `400 × 156 px` no modo `confirm`) com `focusable: false` durante atuação.
  - Exibe: badge da topologia ativa (ex.: `Jev + LLM`), transcrição da fala do usuário, stream curto de texto/status do agente, toggle rápido `Silencioso / Texto / Voz`, botão `Mic (PTT)`, botão `Lápis (Apontar)`, input de texto opcional (só ativa foco ao clicar ou atalho de digitar e devolve o foco ao app alvo ao enviar) e botão `Parar (Esc)`.
  - No modo `handoff_confirm`: exibe a ação pendente, o motivo do guardrail e botões `Aprovar (Enter)` / `Recusar (Esc)`.
- **`src/client/lilka/electron/ambient/drawing-overlay.ts` + `src/client/lilka/features/ambient-capture/HandoffOverlayLayer.tsx`:**
  - Mantém `setContentProtection(true)` e `setIgnoreMouseEvents(true, { forward: true })` para toda a camada do agente.
  - Renderiza:
    1. **Cursor virtual suave do Handoff** com rótulo da ação atual (*"Clicando em Salvar…"*).
    2. **Highlight / bounding box com pulso** sobre o alvo selecionado (tanto em execução quanto no **modo Guia**, onde apenas destaca/circula sem clicar).
    3. **Tinta do usuário sob demanda (reuso do Annotate):** permite riscar/circular um elemento na tela enquanto fala, enviando `{ strokes, cropFrame }` ao `HandoffSessionBus` junto à fala!
- **`src/client/lilka/electron/preload.ts` & `src/client/lilka/types/electron.d.ts`:**
  - Expor `window.electronAPI.handoff` (`sendPrompt`, `approveAction`, `rejectAction`, `setOutputMode`, `togglePause`, `stop`, `onOverlayTelemetry`).

### Critérios de Validação — Fase 2
- `cargo test` em `src/infrastructure/native/ambient-capture/` validando máquina de estados do Handoff (`handoff_toggle`, `handoff_ptt_*`, `Esc` em 2 estágios), `scene_diff` em frames sintéticos e filtro de PID no `human_interrupt`.
- `bun run build:ambient-native && bun run build:desktop-runtime` validando `ambient-capture.node < 2.5 MiB`, `dlopen` real no macOS 27+ e `coreBytes < 115 MiB`.
- Smoke real macOS: `start_live_screen_watch` + `grab_live_frame_jpeg_json` (< 50 ms) + `ocr_live_frame_json` retornando caixas válidas, com PID do Lilka excluído da captura.
- Teste unitário `hotkey-dispatch.test.ts` cobrindo 100% dos novos literais Rust ↔ Electron.

---

## Fase 3 — Motor Canônico Composicional (`HandoffEngineComposer`), Segurança, Playbooks & UI Global

### Objetivo
Entregar o **Handoff v1 completo e utilizável de ponta a ponta**: motor composicional adaptativo funcionando com qualquer subconjunto de **Decisions (Jev)**, **LLM**, **Image**, **Voice** e contrato já pronto para **Live**, com guardrails em 2 camadas, memória procedural simples por `bundleId`, histórico persistido e integração completa no menu global e em Settings.

### Entregas Técnicas

#### 3.1 Entidades SQLite Aditivas & Repositórios (`src/server/lilka/handoff/domain/`)
Criadas automaticamente por `ensureAdditiveSqliteSchema` em `initialize-lilka-data-source.ts` (zero migração manual):
- **`HandoffSessionEntity` (`handoff_session_entity`):** `id`, `title`, `topologyId` (ex.: `decisions_only`, `decisions_llm`, `decisions_image`, `image_llm`, `llm_only`, `image_only`, `live_decisions`, `full_adaptive`), `activePiecesJson`, `outputMode`, `status`, `turnCount`, `actionCount`, `transcriptSummary`, `timelineJson` (log sanitizado de eventos/ações — **nunca salva screenshots em disco por padrão**), `startedAt`, `endedAt`.
- **`HandoffPlaybookEntity` (`handoff_playbook_entity`):** `id`, `bundleId`, `appName`, `intentTitle`, `keywords`, `stepsJson` (sequência curta de atalhos/ações validadas), `source: 'builtin' | 'learned' | 'user'`, `successCount`, `lastUsedAt`, `createdAt`.
- **`UserSettingsEntity.ambientCaptureConfig`:** estender `AmbientCaptureConfigSchema` com o sub-objeto `handoff: HandoffConfigSchema` (reaproveitando o mesmo fluxo de persistência de `AmbientSettingsService` sem alterar schema de `UserSettingsEntity`).

#### 3.2 Motor Composicional (`src/server/lilka/handoff/domain/engine/` & `application/services/`)
- **`HandoffSessionBus` (`handoff-session-bus.service.ts`):**
  - Fila ordenada por timestamp estilo Hex que funde `user_text`, `user_utterance_final`, `user_ink_mark`, `screen_scene_changed`, `action_result` e `human_interrupt` em um **snapshot de contexto sincronizado** para o cérebro ativo.
  - Aplica `AbortController` por turno e por sessão — qualquer `human_interrupt` ou nova fala (`barge-in`) aborta o turno/batch imediatamente.
- **`HandoffEngineComposer` (`handoff-engine-composer.ts`):**
  - Recebe o `CapabilityVector` efetivo (`{ llm, image, decisions, voiceStt, voiceTts, live }`) resolvido de `HandoffConfig.slots` + `UserSettings.defaultCapabilityModels` + disponibilidade real dos provedores.
  - Valida existência de ao menos 1 motor ativo (`decisions || llm || image || live`); se nenhum estiver configurado, retorna diagnóstico acionável com link direto para `Console › Models › Padrões`.
  - Compõe o plano de execução `ComposedHandoffStrategy` cobrindo todas as combinações:
    1. **`decisions_only` (S1 Ultrafast AX Driver — estilo Jev):** usa `open-computer-use.query` e `get_app_state` (AX indexado sem imagem) → 1 chamada `ctx.decisions.askMany` decide em paralelo `action` (`click | set_value | press_key | scroll | query | done`), `target_index` (`choice`), `needs_free_text` (`noul`) e `risk_flag` (`noul`). Aceita texto literal ditado pelo usuário para `set_value`/`type_text`. Se `needs_free_text > 0.7`, pausa e pede ao usuário (ou sugere ativar um slot `LLM`).
    2. **`llm_only` (S2 AX Planner):** recebe janela ativa + resultado de `query` + árvore AX podada + playbooks do `bundleId` e retorna JSON estruturado com micro-batch de 1–4 ações + `spokenOrTextReply` curto (<= 2 frases).
    3. **`image_only` (Visual VLM Driver):** recebe frame JPEG do `LiveFrameBridge` (ou `get_app_state` screenshot) + marcas/tinta do usuário + OCR opcional e emite ações por coordenada/elemento + crop zoom sob demanda.
    4. **`decisions_llm` (Dual-Process S1 + S2):** `LLM` quebra intenções complexas e gera textos livres sob demanda; `Decisions` (Jev) pilota o loop rápido passo a passo (`query` + `choice` + verificação `noul("sub-objetivo atingido?")` + anti-loop), cortando 60–80% das chamadas ao LLM.
    5. **`decisions_image` (S1 Fast-Path + Visual Escalation):** `Decisions` navega via AX; quando `noul("alvo presente no AX?") < 0.5` ou app é canvas (Figma/PDF/WebGL), aciona `Image` para localizar o alvo visual e devolve o controle a `Decisions`.
    6. **`image_llm` (Planner + Grounder):** `LLM` planeja com contexto textual/AX e `Image` (ex.: VLM local MLX `UI-TARS-1.5` / `Qwen3-VL` ou VLM cloud) faz grounding visual/crop de alta precisão.
    7. **`live_*` (`live_only`, `live_decisions`, `live_image`, `full_adaptive`):** o contrato de composição já suporta `Live` como canal principal de percepção/conversa e injeta **`Decisions` como co-processador de precisão AX (`query` + `choice`) e guardrails** e **`Image` como zoom 4K sob demanda**. Na Fase 3, modelos `any-to-any` HTTP (`omni_http`) já operam nesse slot; na Fase 4 entra o transporte WebSocket duplex nativo (`gemini_live_ws` / `openai_realtime_ws` / `omni_ws`).
  - **Degradação automática:** se uma peça falhar em runtime (timeout/quota/offline, ex.: `mac-ia` desconectado), o composer recompila o motor em voo com as peças remanescentes válidas e avisa discretamente na Floating Bar.
- **`HandoffVisualContextPruner` (`handoff-visual-context-pruner.ts`):**
  - Mantém no máximo os **2 últimos screenshots** na janela ativa de mensagens; turnos anteriores são comprimidos em linhas de 1 frase (`[step 3] query("Enviar") -> click("Enviar") -> scene_diff=0.21`), preservando prefixo de sistema para KV-cache.
- **`HandoffMicroBatchExecutor` (`handoff-micro-batch-executor.service.ts`):**
  - Executa micro-batches de 1–4 ações sequenciais (ex.: `press_key("cmd+k")` → `type_text("engineering")` → `press_key("return")`), verificando `human_interrupt` e `scene_diff` entre passos e abortando o batch no primeiro desvio inesperado ou erro do MCP.
- **`HandoffSafetyService` (`handoff-safety.service.ts`):**
  - **Camada 1 (Determinística, 0 ms):** bloqueia captura/leitura em `protectedBundleIds` (Keychain, 1Password, Bitwarden); marca como exigindo confirmação ações em Terminal/iTerm/Warp, deleções, envios externos, checkout/pagamento ou modificações de sistema conforme `confirmationPolicy` (`strict` | `balanced` | `fast`).
  - **Camada 2 (`Decisions` System 1, quando disponível):** para ações de risco médio/alto ou quando há texto externo visível na tela, dispara `ctx.decisions.askMany` avaliando `risk_level` (`safe | confirm_user | block`) e `possible_injection` (`noul` contra *indirect prompt injection* em `<untrusted_screen_state>`).
  - Quando precisa de aprovação, pausa a sessão em `handoff_confirm` na Floating Bar e aguarda resposta do usuário (botão, `Enter`/`Esc` ou voz *"confirma"* / *"cancela"*).
- **`HandoffPlaybookService` (`handoff-playbook.service.ts`):**
  - Seed inicial com atalhos macOS universais e de apps comuns (Finder, Safari/Chrome, Slack, Linear, VS Code, Notion, Figma).
  - Lookup determinístico por `bundleId` + ranking lexical simples (< 1 ms) na entrada do turno — zero overhead de rede.
  - Permite salvar/editar/excluir rotinas aprendidas pelo usuário.

#### 3.3 Transporte Loopback, tRPC & Integração na UI Global
- **`HandoffWsGateway` (`src/server/lilka/handoff/inbound/controllers/handoff-ws.controller.ts`):**
  - Registra WebSocket loopback (`/ws/handoff`, usando `ws` já em `package.json`, validando token efêmero de sessão gerado no bootstrap) para comunicação sub-10ms entre Electron Main (`HandoffDesktopController`) e `HandoffSessionService`.
  - Mantém sincronização de estado com `AmbientEventsService` para a Tray e o app principal.
- **`HandoffRouter` (`src/server/lilka/handoff/inbound/routers/handoff.router.ts`):**
  - Procedures tRPC: `getConfig`, `updateConfig`, `previewTopology` (retorna exatamente qual motor o composer montará com as peças atuais!), `probeDesktopControl` (testa conexão MCP `open-computer-use` + TCC), `listSessions`, `getSession`, `deleteSession`, `listPlaybooks`, `upsertPlaybook`, `deletePlaybook`.
- **UI Global (4ª funcionalidade no mesmo menu):**
  - **`src/client/lilka/features/ambient-capture/GlobalCapturesView.tsx`:** adicionar 4º botão rápido **Handoff** em `HeaderQuickActions` e 3ª aba **Handoff (Sessões & Playbooks)** (`HandoffSessionsTab.tsx`).
  - **`src/client/lilka/features/ambient-capture/AmbientCaptureSettingsSection.tsx`:** adicionar painel **Handoff** (`HandoffSettingsPanel.tsx`) com:
    - Diagnóstico + botão `Testar conexão MCP open-computer-use` (mostrando `list_apps` + status TCC).
    - Seletores independentes das 5 peças (`LLM`, `Image`, `Decisions`, `Voice`, `Live`) com opção `Usar padrão global` / modelo específico / `Desativado` + **card em tempo real da topologia montada** (ex.: *"Motor ativo: Dual-Process (Jev S1 + LLM) + escalada Visual"*).
    - Modo de resposta padrão (`Texto` | `Silencioso` | `Voz`), política de confirmação (`Strict` | `Balanced` | `Fast`), atalho global e lista editável de apps protegidos.
  - **`src/server/lilka/app.module.ts`:** registrar `HandoffModule`.
  - **Codegen & i18n:** atualizar `src/client/lilka/i18n/{pt,en,es}.ts` (paridade total) e rodar `bun run generate`.

### Critérios de Validação — Fase 3
- Testes unitários em `test/unit/server/lilka/handoff/`:
  - `handoff-engine-composer.test.ts`: cobre **todas as combinações** (`decisions_only`, `llm_only`, `image_only`, `live_only`, `decisions_llm`, `decisions_image`, `image_llm`, `live_decisions`, `full_adaptive`, nenhum modelo configurado e degradação automática em erro de provedor).
  - `handoff-safety.service.test.ts`: cobre apps protegidos, políticas `strict/balanced/fast`, bloqueio de *prompt injection* via `decisions.askMany` e fluxo `confirm_user`.
  - `handoff-micro-batch-executor.test.ts`: cobre aborto imediato em `human_interrupt` e em divergência de `scene_diff`.
  - `handoff-visual-context-pruner.test.ts`: garante teto estrito de 2 screenshots na janela ativa.
  - `handoff-playbook.service.test.ts`: lookup por `bundleId` + ranking lexical < 5 ms.
- Teste de integração `test/integration/server/lilka/handoff/handoff-session.integration.test.ts`: sessão completa sobre SQLite real + MCP mockado + `Decisions` (Jev) mockado + `LLM`/`Image` mockados provando execução em modo `Decisions-only`, `Decisions+LLM` e `Live+Decisions` com aprovação inline e interrupção humana.
- `bun run generate && bun run check` (`check:runtime-policy`, `typecheck`, `lint`, `knip`, `depcruise`, `check-repo-health`) **100% verde**.
- Smoke real macOS com `open-computer-use` conectado: acionar `⌃ Space`, falar ou digitar *"abre a Calculadora e faz 12 vezes 8"* → Floating Bar mostra status em texto sem roubar foco, `DrawingOverlay` destaca os alvos, `open-computer-use` executa as ações, mexer o mouse físico pausa imediatamente em `< 20 ms`.

---

## Fase 4 — Hands-Free VAD Contínuo, Resposta por Voz & Adaptador `Live` (`any-to-any` WebSocket)

### Objetivo
Elevar o Handoff à fluidez conversacional contínua: entrada mãos-livres com VAD local, saída de voz opcional com proteção contra eco e transporte WebSocket bidirecional real para modelos **`live` (`any-to-any`)** operando em sinergia com **`Decisions` (Jev)** e **`Image`**.

### Entregas Técnicas

#### 4.1 Áudio Streaming & Silero VAD Local (`voiceInputMode: 'vad'`)
- **`src/infrastructure/native/ambient-capture/src/audio_mic.rs`:**
  - Adicionar modo de captura contínua por chunks PCM 16 kHz (quadros de `32 ms`) com detecção de atividade de voz (Silero VAD em runtime leve ou detector energético adaptativo + endpointing configurável de `450 ms`), emitindo eventos `speech_start`, `speech_chunk` e `speech_end` para o `HandoffDesktopController`.
  - Suporte a STT rápido local (**Parakeet TDT** via endpoint local/MLX quando configurado) além de Groq/OpenAI/Whisper Local.

#### 4.2 Resposta por Voz Opcional (`outputMode: 'voice'`)
- **`src/server/lilka/handoff/outbound/adapters/handoff-tts.adapter.ts`:**
  - Sintetiza respostas curtas via `DotAgentsAudioClient` (OpenAI TTS, Google Gemini TTS, Kokoro-82M via MLX `openai-compatible`) com fallback zero-config para `AVSpeechSynthesizer` nativo no macOS.
  - Reprodução no Electron Main com **cancelamento imediato (< 30 ms)** no evento `speech_start` (barge-in) e supressão de eco/ducking do microfone (reaproveitando `echo.rs` já no `lilka-ambient-native`) enquanto o agente fala.

#### 4.3 Adaptador `LiveStreamBrain` (WebSocket Bidirecional `any-to-any`)
- **`src/server/lilka/handoff/outbound/adapters/live-stream-brain.adapter.ts`:**
  - Implementa `HandoffCognitionPort` com drivers plugáveis conforme `realtimeProtocol` do modelo no slot `live`:
    1. **`gemini_live_ws`:** WebSocket `BidiGenerateContent` enviando áudio PCM 16 kHz em chunks de 20–40 ms + frames JPEG event-driven (até 1 FPS do `LiveFrameBridge`), declarando tools do `open-computer-use` no `setup`, ativando `ContextWindowCompressionConfig` e `SessionResumptionConfig`, suportando resposta em `TEXT` (default) ou `AUDIO` (`outputMode === 'voice'`).
    2. **`openai_realtime_ws`:** WebSocket OpenAI Realtime para áudio full-duplex + function calling + injeção de observações visuais/AX.
    3. **`omni_ws`:** protocolo compatível para servidores locais `Qwen3-Omni` / `Qwen2.5-Omni` (ex.: `mac-ia` MLX/vLLM em `127.0.0.1:18080`).
  - **Sinergia nativa `Live + Decisions` (Jev) e `Live + Image`:**
    - Quando o modelo `Live` emite uma intenção de clique/interação, o `HandoffEngineComposer` intercepta via co-processador `Decisions` (`open-computer-use.query` + `decisions.choice` para travar o elemento AX exato + `decisions.askMany` para gate de segurança/anti-injection) antes de despachar ao `DesktopControlPort`.
    - Quando o modelo `Live` solicita inspeção de detalhe em tela 4K ou UI densa, invoca `grab_live_frame_jpeg_json(crop)` + `Image` (se configurado) e injeta o resultado como `ToolResponse`.

#### 4.4 Evolução Opcional de Busca Semântica (`sqlite-vec`)
- Integrar histórico de `HandoffSessionEntity` no `AmbientSearchService` (busca unificada com Capturas e Reuniões).
- Adicionar índice opcional `sqlite-vec` em `HandoffPlaybookService` ativado automaticamente apenas quando `ctx.embeddings` estiver configurado e a base ultrapassar > 40 playbooks ou para consultas cross-app.

### Critérios de Validação — Fase 4
- Testes unitários de `LiveStreamBrain` com servidor WebSocket mockado validando: handshake `setup`, envio de frames sob demanda, execução de `ToolCall` interceptada pelo co-processador `Decisions` (Jev), *barge-in* cancelando fala/ação e degradação automática para `CanonicalComposableBrain` em queda de WS.
- Testes de TTS/barge-in validando cancelamento imediato e ausência de auto-transcrição (eco).
- Smoke E2E real macOS em modo `Live + Decisions` (texto e voz) + verificação completa de `bun run check`, `bun run test:client`, `bun run build:desktop-runtime` (`coreBytes < 115 MiB`) e `ELECTRON=true vite build`.

---

## Riscos Residuais & Matriz de Contingência

| Risco | Impacto | Plano de Contingência |
| :--- | :--- | :--- |
| **Permissões TCC em modo dev vs empacotado** | Em dev, `open-computer-use` herda TCC do terminal e não do `Electron`, podendo falhar `get_app_state`. | `probeDesktopControl` exibe exatamente qual processo/PID precisa de TCC e orienta abertura da aba exata em Ajustes do Sistema. |
| **Latência de rede em `Decisions` cloud vs local** | Se `typesafe/jev-latest` sofrer pico de latência, loop S1 desacelera. | Timeout curto por chamada (`3 s`) + fallback automático para `Apple Intelligence` ou heurística/LLM no `HandoffEngineComposer`. |
| **Sobrecarga de tokens em `Live` WebSocket** | Sessão longa sem compressão degrada latência e cota. | Enviar frames apenas em mudança `scene_diff` (estilo Hex) + `ContextWindowCompressionConfig` + pausa automática após 2 min de inatividade. |
| **Paridade i18n e gates do repositório** | Falha em testes de paridade PT/EN/ES, `knip`, `depcruise` ou `generate:check`. | Rodar `bun run generate && bun run check` ao final de cada fase antes de avançar para a próxima. |
