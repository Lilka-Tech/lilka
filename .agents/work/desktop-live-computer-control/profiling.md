# Profiling: Handoff — Controle Composicional do Computador em Tempo Real (Skydive + Hex + Jev → Lilka)

> **Escopo:** Levantamento técnico para adicionar o **Handoff** como quarta funcionalidade global do Lilka no mesmo grupo de **Transcribe (Ditado)**, **Annotate (Captura Anotada)** e **Meetings (Reuniões)** — independente de projeto de agente e focado na v1 em **macOS (Apple Silicon)** — combinando controle desktop via MCP **`open-computer-use` (`ifuryst/open-codex-computer-use`)**, percepção orientada a eventos estilo **Hex**, motor cognitivo **composicional e agnóstico** capaz de operar com qualquer combinação de **LLM**, **Image (Vision)**, **Decisions (System 1 / Jev)**, **Voice** e **Live (`any-to-any`)**, e resposta configurável em texto, silencioso ou voz.

---

## 1. Visão do Produto e Enquadramento no Menu do Lilka

### 1.1 Quarta funcionalidade do bloco desktop global

Hoje o Lilka entrega três fluxos ambient independentes de projeto de agente na ativação, integrados em `AmbientMenuTray` (`src/client/lilka/electron/ambient/tray.ts`), na sidebar global `Capturas & Voz` (`ProjectsListLayout.tsx:95` → `GlobalCapturesView.tsx`), na `FloatingBarWindow`, no `DrawingOverlayWindow` e em `Settings › Captura & Voz` (`AmbientCaptureSettingsSection.tsx`):

| # | Funcionalidade | Papel | Vínculo a Projeto | Superfícies |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Transcribe / Ditado** (`⌥ Space`) | Fala → texto limpo colado no cursor ativo | Global | Tray, `GlobalCapturesView`, `FloatingBarWindow` |
| 2 | **Annotate** (`⌥⇧ A`) | Tela + voz + tinta → prints/keyframes + prompt no clipboard | Global (opcionalmente movível) | Tray, `GlobalCapturesView`, `FloatingBarWindow`, `DrawingOverlayWindow` |
| 3 | **Meetings** (`⌥⇧ M`) | Detecção passiva + áudio dual-track isolado → transcrição e notas | Opcional na captura / vinculável | Tray, `GlobalCapturesView`, `FloatingBarWindow`, `ProjectRecordingsSection` |
| 4 | **Handoff** *(Nova)* | **Conversar por voz e/ou texto vendo o agente operar o computador em tempo real, com interrupção instantânea e motor adaptativo às peças configuradas** | **Global (independente de projeto)** | **Tray, `GlobalCapturesView`, `FloatingBarWindow`, `DrawingOverlayWindow` (cursor virtual + destaques + tinta)** |

### 1.2 Decisões de produto já fechadas

1. **Nome oficial:** **Handoff**.
2. **Entrada na v1:** **Push-to-Talk / Toggle rápido + campo de prompt de texto** na Floating Bar (reaproveitando imediatamente `audio_mic.rs` + transcrição), evoluindo para **Hands-Free contínuo com Silero VAD**.
3. **Saída desacoplada (3 modos):** `text` (padrão — status e resposta curta em streaming na Floating Bar sem roubar foco), `silent` (apenas overlay visual + log discreto) e `voice` (TTS opcional ou áudio nativo do modelo `live`, com proteção de eco e corte instantâneo em *barge-in*).
4. **Taxonomia de modelos:** adotar o padrão **`live` / `any-to-any`** alinhado ao Hugging Face Hub (em vez de um slot proprietário de computer use), permitindo misturar qualquer combinação de **LLM**, **Image**, **Decisions**, **Voice** e **Live**.
5. **Motor canônico na v1:** nasce **composicional e já adaptado estruturalmente para receber `Live`** (com contratos e composição prontos para mesclar `Live` com `Decisions`, `Image`, `LLM` e `Voice`), mesmo que o transporte WebSocket de `Live` entre funcional em fase seguinte.
6. **Escopo de SO na v1:** **macOS (Apple Silicon)**, com contratos portáveis para futura expansão a Windows/Linux.

---

## 2. Referências Externas: OpenAI Skydive, Jev (System 1) e MCP `open-computer-use`

### 2.1 Como a OpenAI faz: Anatomia do Skydive

O **OpenAI Skydive** (app desktop ChatGPT para macOS 26+ em Apple Silicon, originado da aquisição da *Software Applications Incorporated* / **Sky**) abandonou o antigo ciclo síncrono de screenshot HTTP (`computer-use-preview`, aposentado em meados de 2026) por cinco pilares:

| Pilar do Skydive | Mecanismo na OpenAI | Ganho / Evidência | Limite para terceiros |
| :--- | :--- | :--- | :--- |
| **Stream contínuo sobre GPT-6.1 Terra** | Vídeo contínuo da tela + stream de áudio do microfone ingeridos em paralelo por um modelo mid-tier rápido (`GPT-6.1 Terra`, ~$1/M input, ~$5/M output na API). | **17× mais rápido** no *Default* e **26×** no *Fastest* (~300 cliques/min); OSWorld 2.1 cai de ~11 min para ~2 min. | Protocolo de vídeo contínuo é fechado no app do ChatGPT; queima cotas semanais rapidamente (modo *Fastest* restrito ao Pro 500). |
| **Sobreposição fala↔ação** | Começa a formular e iniciar ações enquanto o usuário ainda termina de falar, aceitando correção no meio da frase. | Elimina latência morta entre fim de fala e primeiro clique. | Exige cancelamento/rollback imediato em mudança de intenção. |
| **Accessibility + Visão** | Lê camadas nativas de acessibilidade em apps padrão e usa visão para layouts customizados/canvas. | Precisão estrutural com menos tokens que pixel puro. | Requer `Accessibility` e `Screen Recording` no macOS. |
| **Cursor virtual + Overlay** | Cursor visual próprio e camada que projeta destaques, setas e anotações ("mostrar" vs "fazer"). | Confiança e rastreabilidade em velocidade de agente. | Overlay precisa ficar invisível na captura enviada ao modelo. |
| **Interrupção e Guardrails em 2 camadas** | Mover o mouse físico, `Esc` duplo ou `Control+Space` cancelam instantaneamente; filtros síncronos avaliam ações de risco. | Controle humano imediato em ações rápidas. | Red-teaming mostra que *indirect prompt injection* na tela ainda desafia filtros rápidos. |

### 2.2 Como um agente opera com Decisions (TypeSafe Jev / System 1)

Diferente de LLMs autoregressivos que geram texto/JSON token a token (500–4000 ms), modelos **System 1** como o **TypeSafe Jev** (`jev-latest`, já cadastrado no `lilka.db` e integrado em `src/server/shared/dotagents/dotagents-decisions.client.ts`) executam decisões fechadas em um único passo com probabilidades calibradas (**~70–500 ms**), usando quatro primitivas:

* **`choice`:** escolhe 1 item entre opções explícitas (ex.: qual ação executar `click | set_value | scroll | press_key | done` e qual elemento indexado da árvore AX clicar).
* **`noul` (`predicate`):** avalia condição booleana retornando probabilidade `[0..1]` (ex.: *"o objetivo já foi concluído?"*, *"precisa gerar texto livre?"*, *"a ação tem risco/prompt injection?"*).
* **`score`:** pontua candidatos numa rubrica ordenada (ex.: ranquear janelas ou elementos AX em telas densas).
* **`askMany`:** dispara múltiplas perguntas `choice` + `noul` + `score` **em uma única chamada em lote**!

**Como o agente de navegador com Jev (*Jev Ultrafast*) funciona na prática:**
1. O ambiente extrai uma lista indexada de controles acessíveis da tela/aba.
2. Em vez de pedir ao LLM *"o que devo fazer agora?"*, o motor dispara `askMany` com o estado e recebe tipado, sem parsing de texto nem alucinação de sintaxe: **(a) ação**, **(b) índice exato do elemento alvo**, **(c) se exige texto livre (`noul`)** e **(d) se concluiu (`noul`)**.
3. O executor dispara a ação diretamente no alvo escolhido.

**Implicação direta para o Handoff:** `Decisions` não é apenas um filtro auxiliar — ele pode atuar como **motor principal de navegação e seleção em alta velocidade** (sozinho sobre a árvore AX, ou acelerando LLM, Image e Live!). Seu único limite intrínseco é não gerar texto aberto (ex.: redigir um e-mail do zero), ponto em que o motor composicional escala automaticamente para `LLM` ou `Live` quando disponíveis (ou pede/usa o texto ditado pelo usuário).

### 2.3 Camada de Controle Desktop: MCP `open-computer-use` (`ifuryst/open-codex-computer-use`)

Em vez de manter código próprio de automação de janelas/input, o Handoff delega toda a atuação e inspeção estruturada de apps ao MCP externo **`open-computer-use`** (`https://mcpservers.org/servers/ifuryst/open-codex-computer-use`, executável via `npx -y open-computer-use` ou binário global `ocu`, mantido por equipe dedicada), conectado de forma persistente pelo `McpsModule` do Lilka.

**Superfície verificada de ferramentas do `open-computer-use` no macOS:**

| Categoria | Tool MCP | Função & Vantagem no Handoff |
| :--- | :--- | :--- |
| **Descoberta** | `list_apps`, `list_windows` | Enumera apps ativos e `window_id` de janelas em foreground e background. |
| **Percepção Direcionada (macOS)** | `query` | **Busca instantânea na árvore AX por texto e/ou role sem renderizar árvore inteira nem tirar screenshot** — encaixe perfeito com `Decisions` (`choice`) e fast-path < 200 ms! |
| **Percepção Completa** | `get_app_state` | Retorna árvore de acessibilidade + metadados da janela + screenshot opcional por `window_id`. |
| **Atuação Mouse** | `click`, `perform_secondary_action`, `scroll`, `drag` | Cliques primário/secundário (por elemento ou coordenada), scroll vertical/horizontal e drag. |
| **Atuação Teclado & Texto** | `type_text`, `press_key`, `set_value` | Digitação, atalhos com modificadores e escrita direta no valor AX de campos de formulário. |
| **Edição Precisa (macOS)** | `select_text` | Seleciona texto ou posiciona cursor (`text`, `cursor_before`, `cursor_after`) validando contra a árvore AX para falhar com segurança em ambiguidade. |

---

## 3. Taxonomia de Modelos: Como o Hugging Face classifica `live` (`any-to-any`) e como o Lilka já modela

### 3.1 Como o Hugging Face Hub salva modelos omnimodais / live

No Hugging Face Hub, modelos que ingerem múltiplas modalidades (`text`, `image`, `audio`, `video`) e geram múltiplas saídas (`text` e/ou `audio` em streaming, como `Qwen/Qwen3-Omni-30B-A3B-Instruct`, `Qwen/Qwen2.5-Omni-7B` e equivalentes) usam o **`pipeline_tag: "any-to-any"`** (com `architecture.input_modalities` e `architecture.output_modalities` no Router API).

### 3.2 Ground Truth no código do Lilka (o que já existe e os 3 gaps exatos)

Auditoria direta em `src/shared/models/model-pipeline-tasks.ts`, `src/server/lilka/models/outbound/seed/huggingface-catalog.helper.ts`, `src/server/lilka/models/domain/services/model-kind-classifier.ts` e `src/shared/models/capability-defaults.schema.ts`:

| Aspecto | Estado Atual no Lilka | Gap a Corrigir para o Slot `live` |
| :--- | :--- | :--- |
| **Tag HF `'any-to-any'`** | **Já existe** em `MODEL_PIPELINE_TASKS` (`model-pipeline-tasks.ts:17`), com `normalizePipelineTag`, badge visual `accent` (`modelPresentation.ts:47`) e i18n PT/EN/ES! | Em `model-pipeline-tasks.ts:132-138`, `PROFILE_BY_TASK['any-to-any']` declara `outputModalities: ['text']` (ignorando `'audio'` para modelos Omni que também falam). |
| **Classificador de modelos live/omni** | `model-kind-classifier.ts:121` **já reconhece** `gpt-realtime`, `gpt-4o-audio`, `qwen-omni` e `gemini-native-audio` como `inputModalities: ['text', 'image', 'audio', 'video']` (ou `['text', 'audio']`) e `outputModalities: ['text', 'audio']`. | Falta incluir `gemini.*live` e distinguir claramente capacidade **`live` (`any-to-any` / duplex streaming)** de um VLM puramente turn-based. |
| **Descoberta automática no Hugging Face Hub** | `HF_MULTIMODAL_HUB_TASKS` (`huggingface-catalog.helper.ts:7-17`) busca 9 tasks (`image-text-to-text`, `text-to-speech`, `automatic-speech-recognition`, etc.). | **Faltam `'any-to-any'`, `'audio-text-to-text'` e `'video-text-to-text'`** em `HF_MULTIMODAL_HUB_TASKS`, impedindo que modelos omni do HF sejam descobertos automaticamente. |
| **Slots globais (`defaultCapabilityModels`)** | `CAPABILITY_MODEL_SLOTS` (`capability-defaults.schema.ts:4-15`) possui 10 slots: `decisions`, `embeddings`, `transcription`, `transcriptCleanup`, `imageGeneration`, `imageInput`, `audioGeneration`, `audioInput`, `videoGeneration`, `videoInput`. | **Falta o slot global `live`** (mapeado para `pipelineTasks: ['any-to-any']` e modelos com capacidade `live` — combinação de entrada multimodal `audio + (image|video)` e/ou protocolo realtime bidirecional `gemini-live` / `openai-realtime` / `omni-stream`). |

**Modelagem recomendada (sem criar slot específico de computer use):**
* Adicionar a capacidade **`live`** em `MODEL_CAPABILITIES` (`model-capabilities.ts`) — satisfeita quando `pipelineTag === 'any-to-any'` **ou** o modelo combina `(audio_input + (image_input | video_input))` **ou** suporta protocolo realtime (`gemini-live`, `gpt-realtime`, `qwen-omni`).
* Adicionar o slot **`live`** em `CAPABILITY_MODEL_SLOTS` (`Console › Models › Padrões`), associado a `SLOT_PIPELINE_TASKS.live = ['any-to-any']` e metadado opcional de transporte (`transport: 'turn_omni' | 'gemini_live_ws' | 'openai_realtime_ws' | 'omni_ws'`).
* Assim, o **Handoff** consome diretamente os slots globais de capacidade do Lilka — e permite sobrescrever por perfil no Handoff: **`llm`**, **`imageInput`**, **`decisions`**, **`voice` (`transcription` + `audioGeneration` opcional)** e **`live` (`any-to-any`)**.

---

## 4. Arquitetura do Motor Composicional do Handoff

### 4.1 Princípio central: o motor se monta conforme as peças disponíveis

Em vez de um pipeline rígido que exige sempre um VLM caro ou sempre uma Live API, o Handoff expõe **5 slots cognitivos plugáveis** (cada um pode estar preenchido por modelo cloud, modelo local MLX/Ollama, Apple Intelligence ou vazio/desabilitado):

```text
  ENTRADAS DO USUÁRIO                PEÇAS CONFIGURADAS (QUALQUER SUBCONJUNTO VÁLIDO)
  • Voz (PTT / Toggle / VAD)         ┌─────────┐ ┌─────────┐ ┌───────────┐ ┌─────────┐ ┌────────┐
  • Texto (Floating Bar)             │   LLM   │ │  Image  │ │ Decisions │ │  Voice  │ │  Live  │
  • Tinta / Ponteiro (Hex)           │ (Text)  │ │ (VLM)   │ │(S1 / Jev) │ │(STT/TTS)│ │(any2any│
                                     └────┬────┘ └────┬────┘ └─────┬─────┘ └────┬────┘ └───┬────┘
                                          └───────────┴────────────┼────────────┴──────────┘
                                                                   ▼
  ┌─────────────────────────────────────────────────────────────────────────────────────────────┐
  │                        HANDOFF ENGINE COMPOSER (Motor Canônico)                             │
  │  Monta dinamicamente a topologia de execução a partir do CapabilityVector ativo:            │
  │                                                                                             │
  │  1. InputStage        → LiveAudioStream | Voice(STT+Cleanup) | TextDirect                   │
  │  2. PerceptionStage   → Hex Event Trigger (SCStream scene_diff) + MCP open-computer-use     │
  │                         (`list_apps`, `list_windows`, `query`, `get_app_state`)             │
  │  3. ControlLoopStage  → Estratégia composta dinamicamente (ver matriz §4.2):                │
  │                         • S1-Primary (Jev)   • S2-Planner (LLM)   • Visual-Grounder (Image) │
  │                         • Live-Stream Adapter (contrato pronto na v1; runtime plugável)     │
  │  4. SafetyStage       → Regras determinísticas (0 ms) + Decisions (System 1) anti-injection │
  │  5. ActuationStage    → MCP `open-computer-use` (persistente) + WorkBrowser CDP (quando no  │
  │                         navegador interno) + Micro-Batch executor com abort em scene_diff   │
  │  6. FeedbackStage     → DrawingOverlay (cursor virtual/destaques) + FloatingBar (silent /   │
  │                         text / voice) + Kill-Switch hardware (mouse físico / Esc duplo)     │
  └─────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 4.2 Matriz de Composição: como cada combinação de peças transforma o motor

O `HandoffEngineComposer` valida que exista ao menos **uma peça de decisão/ação** (`LLM`, `Image`, `Decisions` ou `Live`) e monta a melhor estratégia para a combinação exata que o usuário ligou:

| Peças Ativas | Topologia Montada pelo Motor | Como executa na prática | Força & Limite Honesto |
| :--- | :--- | :--- | :--- |
| **Só `Decisions` (Jev)** | **S1 Ultrafast AX Driver** *(estilo Jev Browser Agent)* | Usa `open-computer-use.query` e `get_app_state` (AX sem imagem). Em 1 `askMany` (70–300 ms) escolhe ação + elemento alvo + fim de tarefa. Digita textos literais ditados pelo usuário via `set_value`/`type_text`. | **Velocidade máxima e custo mínimo.** Não redige textos criativos livres nem enxerga canvas sem AX (pede confirmação/texto ao usuário). |
| **Só `LLM` (Texto)** | **S2 Structured AX Planner** | Lê `list_windows` + `query` + árvore AX compacta e emite micro-batches de 1–4 chamadas `open-computer-use` + resposta curta em texto. | Ótimo para apps nativos/web, raciocínio multi-passo e redação de texto. Cego em canvas/Figma/imagens sem AX. |
| **Só `Image` (VLM)** | **Visual End-to-End Driver** | Captura frame event-driven (`SCStream` / `get_app_state`), aplica SoM/grid ou crop e retorna coordenadas `(x, y)` + ações para `open-computer-use`. | Universal (funciona em Figma, PDFs, jogos, canvas). Mais lento e caro em apps onde AX resolveria em 100 ms. |
| **Só `Live` (`any-to-any`)** | **Realtime Omni Stream** *(contrato pronto na v1; runtime WS plugável)* | Stream contínuo de voz + frames de tela + `ToolCall` direto no `open-computer-use`, com resposta nativa em texto e/ou voz. | Experiência mais próxima do Skydive (barge-in nativo). Depende de modelo/provedor compatível com `live`. |
| **`Decisions` + `LLM`** | **Dual-Process S1+S2** | **LLM** planeja objetivos complexos e gera textos livres; **Decisions (Jev)** pilota o loop rápido passo a passo (seleção de elementos via `query` + `choice`, verificação `noul("concluiu?")`, anti-loop e gate de segurança). | **Corte de 60–80% nas chamadas lentas ao LLM** mantendo inteligência total em tarefas complexas e redação. |
| **`Decisions` + `Image`** | **S1 Fast-Path + Visual Escalation** | **Decisions** navega em alta velocidade via AX; se `noul("alvo está no AX?") < 0.5` ou app for canvas, aciona **Image** para localizar o alvo visual e devolve o controle a **Decisions** para validar progresso e seguir. | Une velocidade de Jev com cobertura visual de VLM, sem precisar de um LLM de texto extra. |
| **`Image` + `LLM`** | **Planner + Grounder** *(estilo Agent S2/S3)* | **LLM** decide o micro-plano com texto/AX; **Image** (ex.: `UI-TARS-1.5` ou `Qwen3-VL` local via MLX) resolve coordenadas precisas quando o elemento exige visão ou crop 4K. | Alta precisão visual + bom raciocínio, ideal para combinar LLM rápido cloud com grounder local MLX. |
| **`Live` + `Decisions`** | **Realtime Conversational + S1 Co-Pilot** | **Live** conduz a conversa contínua vendo/ouvindo o usuário; **Decisions (Jev)** apoia qualquer ação do Live com: (1) desambiguação exata de elementos AX via `query` + `choice` (zero clique errado), (2) gate de segurança e anti-prompt-injection paralelo via `askMany`, (3) triagem de estagnação/progresso. | **Sinergia de altíssimo valor:** corrige as duas maiores fraquezas do Skydive (erros de coordenada e vulnerabilidade a *prompt injection* em alta velocidade). |
| **`Live` + `Image` (+ `Decisions` / `LLM`)** | **Full Adaptive Stack** | `Live` = canal contínuo; `Decisions` = seleção AX instantânea + safety + roteamento; `Image` = zoom/grounding de alta resolução sob demanda em UIs densas 4K; `LLM` = síntese longa/código sob demanda; `Voice` = fallback STT/TTS se `Live` estiver em modo texto-only. | Máxima resiliência: se uma peça falhar ou atingir cota, o composer degrada automaticamente para a próxima combinação válida sem derrubar a sessão! |

* **`Voice` é ortogonal:** acopla entrada de voz (PTT/Toggle → STT → `TranscriptCleanupService`) e saída TTS opcional a **qualquer** combinação acima que não esteja usando áudio nativo do `Live`.

### 4.3 Contratos preparados desde a v1 para receber `Live` sem refatoração

Para que o motor canônico já nasça pronto para `Live` (mesmo que o adaptador WebSocket completo entre depois), o núcleo separa três portas limpas:
1. **`HandoffSessionBus` (Event-Driven, estilo Hex):** todo estímulo chega como evento timestampado tipado — `user_text`, `user_speech_chunk`, `user_utterance_final`, `user_ink_mark`, `screen_scene_changed`, `ax_snapshot_updated`, `action_batch_result`, `human_interrupt`.
2. **`HandoffCognitionPort`:** interface unificada implementada tanto pelo `CanonicalComposableBrain` (v1: orquestra `Decisions`, `LLM`, `Image`, `Voice` em turnos rápidos) quanto pelo futuro `LiveStreamBrain` (mantém sessão duplex `any-to-any` alimentada pelos mesmos eventos do `HandoffSessionBus`, podendo invocar `Decisions` e `Image` como co-processadores!).
3. **`DesktopControlPort`:** contrato fino sobre o MCP `open-computer-use` (com fallback transparente para `WorkBrowser` CDP quando a janela ativa for o navegador interno do Lilka).

---

## 5. Modelos Locais, Cloud e o Papel Real de Embeddings em Memória Procedural

### 5.1 Opções de modelos por papel (Hardware verificado: M3 Max 36 GB + `mac-ia` M5 Pro opcional)

| Peça | Local / Apple Silicon (M3 Max 36 GB ou `mac-ia` MLX `127.0.0.1:18080`) | Cloud Rápida (Catálogo Lilka) | Observação Prática |
| :--- | :--- | :--- | :--- |
| **Decisions (System 1)** | Apple Intelligence `FoundationModels` (já ativo neste Mac, ~200–400 ms com prewarm) ou modelo MLX pequeno 1.7B–4B em modo structured choice | **TypeSafe `jev-latest`** (já cadastrado no `lilka.db`!, 70–300 ms, `choice`/`noul`/`score`/`askMany` nativos) | Jev real entrega probabilidades calibradas + batch em 1 RTT; é o padrão-ouro para o slot `decisions`. |
| **LLM (Texto)** | MLX / Ollama (`Qwen3-8B-4bit`, `Llama-3.3`, `Gemma-3`) | Groq, Cerebras, OpenAI `gpt-6.1-terra` / `gpt-4.1-mini`, Gemini Flash, Claude Haiku/Sonnet, Lilka Free | Priorizar baixo TTFT e saída JSON estruturada sem reasoning longo no hot-path. |
| **Image (Vision / Grounding)** | MLX (`UI-TARS-1.5-7B-4bit` ~4.5 GB, `Qwen3-VL-4B/8B-4bit` ~3–5.5 GB, `Fara-7B-4bit`) + Apple Vision OCR (`VNRecognizeTextRequest`, 0 MB, ~50 ms para texto clicável) | `gpt-6.1-terra`, `gemini-2.5-flash` / `gemini-3-flash`, `claude-sonnet`, `nemotron-3.5-super-vl` | Com `open-computer-use.query`, a visão só precisa rodar quando o alvo não está no AX ou há ambiguidade visual. |
| **Voice (STT / TTS)** | STT: **Parakeet TDT** (MLX/CoreML, ~600 MB, 2.8× mais rápido que Whisper, sem alucinação em silêncio) ou `whisper-local`. VAD: **Silero VAD** (~2 MB). TTS opcional: **Kokoro-82M** (~300 MB) ou `AVSpeechSynthesizer`. | STT: Groq `whisper-large-v3-turbo` (~150–300 ms), OpenAI `gpt-4o-mini-transcribe`. TTS: OpenAI / Gemini TTS (`DotAgentsAudioClient` já pronto). | Tudo reutiliza o pipeline já existente em `DictationOrchestratorService` e `DotAgentsAudioClient`. |
| **Live (`any-to-any`)** | `Qwen3-Omni-30B-A3B-Instruct` (MLX/vLLM no `mac-ia` M5 Pro), `Qwen2.5-Omni-7B` (MLX no M3 Max) | **Google Gemini Live API** (WebSocket áudio + frames 1 FPS + `ToolCall`), **OpenAI Realtime API** | Slot `live` aceita modelos `any-to-any` locais ou cloud; transporte WS entra via `LiveStreamBrain`. |

> **Disponibilidade de `mac-ia`:** durante a auditoria, `mac-ia` (`192.168.250.2` / `127.0.0.1:18080`) estava offline (`mac-ia-ping-fail`). O Handoff deve tratar `mac-ia` como endpoint `openai-compatible`/`vllm` oportunístico, degradando automaticamente para modelos locais no M3 Max ou cloud quando offline.

### 5.2 Memória Procedural e Embeddings: explicação clara e análise crítica honesta

**O que é memória procedural no controle do computador?**
É o conhecimento de **como executar rotinas recorrentes em cada aplicativo** (por exemplo: *"no Slack, abrir conversa com alguém = `Cmd+K` → digitar nome → `Enter`"* em vez de procurar na sidebar clicando; *"no Linear, criar issue = tecla `C`"*; *"no Figma, rodar ação rápida = `Cmd+/`"*). Reaproveitar essas receitas troca sequências lentas de 5–8 cliques por 1–2 atalhos determinísticos.

**Como embeddings entram nisso?**
O usuário nunca fala exatamente as mesmas palavras: hoje diz *"chama o João no Slack"*, amanhã diz *"manda uma DM pro João"*, depois *"abre o chat do João"*. Uma busca literal por palavra-chave falha. Um modelo de embedding converte cada frase em um vetor numérico onde sentidos parecidos ficam geometricamente próximos, permitindo que o `sqlite-vec` encontre a receita *"abrir conversa direta no Slack"* mesmo com vocabulário diferente.

**Análise crítica — Embeddings são mesmo o maior ganho aqui? NÃO na v1!**
Reavaliando com rigor:
1. **Quando a base é pequena (10 a 40 atalhos/receitas por app):** filtrar por `bundleId` do app ativo já reduz o universo para ~15 itens. Injetar esses 15 atalhos direto no contexto (ou ranquear com busca lexical/BM25 em 0,2 ms ou `decisions.choice`) é **mais simples, mais barato, determinístico e tem latência zero** — embeddings não trazem ganho real aqui!
2. **Quando embeddings passam a valer a pena (escala / Fase 3+):**
   - Quando o usuário acumula **centenas ou milhares de procedimentos cross-app** gravados ao longo do tempo (ex.: *"faz aquele fechamento de sprint que eu faço toda sexta"*, envolvendo Jira + Slack + Chrome sem o usuário citar qual app abrir).
   - Para **busca semântica no histórico de sessões do Handoff** (unificada ao `AmbientSearchService`, que já usa `sqlite-vec`).
3. **Conclusão prática:** começar a memória procedural de forma **simples e determinística por `bundleId` (tabela SQLite de playbooks por app + busca lexical)**, deixando `ctx.embeddings` + `sqlite-vec` como camada opcional/progressiva para busca cross-app e histórico longo — evitando adicionar latência de rede ou complexidade desnecessária no hot-path da v1.

---

## 6. Inventário Atual do Lilka & Integração Exata

### 6.1 O que já está pronto no Lilka para o Handoff

| Subsist. | Arquivos Verificados no Repositório | O que o Handoff reaproveita direto | O que precisa ser adicionado |
| :--- | :--- | :--- | :--- |
| **MCP Runtime** | `src/server/lilka/mcps/outbound/adapters/mcp-connection.adapter.ts`, `mcps.module.ts` | Cliente MCP persistente (`StdioClientTransport` e `StreamableHTTPClientTransport`) com pool de conexões vivas em `this.clients`. | Conectar e manter sessão dedicada ao `open-computer-use` com **timeout curto por ação** (ex.: 10–15 s em vez dos 120 s default) e política explícita para permitir chamadas no modo `Decisions-only` sem exigir geração LLM (`assertGenerationAllowed` em `mcp-connection.adapter.ts:88` precisa respeitar o contexto de Handoff!). |
| **Addon Nativo `lilka-ambient-native` (1.90 MiB)** | `src/infrastructure/native/ambient-capture/src/{lib,hotkey_tap,audio_mic,paste,permissions,visual_capture}.rs` + `swift/{ScreenRecorderBridge,AppleIntelligenceBridge}.swift` | `CGEventTap` (atalhos + `Esc` + `CFMachPortInvalidate` #2968), microfone 16 kHz (`cpal` + RMS), `SCStream` excluindo PID do Lilka, `scene_diff` 8×6 imune ao cursor, `AppleIntelligence` on-device, sondas TCC, folga de **29,4 MiB** no budget de `115 MiB` (`build-desktop-runtime.ts`). | (1) Hotkey do `Handoff` em `hotkey_tap.rs`; (2) **tap passivo separado** (`kCGEventTapOptionListenOnly`, respeitando invariante #1215 do Hex) para detectar movimento/clique físico humano como **kill-switch < 20 ms**; (3) extensão em `ScreenRecorderBridge.swift` para **ring buffer de frame em RAM + `scene_diff` ao vivo** (Hex event-driven sem gravar vídeo em disco) e opcional Apple Vision OCR (`VNRecognizeTextRequest`). |
| **Electron UI Flutuante & Overlay** | `src/client/lilka/electron/ambient/{ambient-controller,floating-bar,drawing-overlay,tray,hotkey-dispatch}.ts`, `FloatingBarApp.tsx`, `DrawingOverlayApp.tsx` | `FloatingBarWindow` (`panel` não-ativante, `screen-saver` nível 1, `setContentProtection(true)`), `DrawingOverlayWindow` (fullscreen transparente, `pop-up-menu` nível 0, `setIgnoreMouseEvents(true, { forward: true })`, `setContentProtection(true)`). | Novos modos `handoff_listening`, `handoff_acting`, `handoff_confirm`, `handoff_paused` na `FloatingBarWindow` (com input de texto rápido, stream de resposta curta, seletor `silent/text/voice` e Stop) + camada de **cursor virtual / bounding-box / modo Guia** no `DrawingOverlayApp`. |
| **Menu Global & Settings** | `tray.ts`, `ProjectsListLayout.tsx:95`, `GlobalCapturesView.tsx`, `AmbientCaptureSettingsSection.tsx`, `DefaultCapabilityModelsPanel.tsx` | Menu da Tray, biblioteca global `?view=captures`, painel `Settings › Captura & Voz`, painel `Console › Models › Padrões`. | (1) 4º item **Handoff** na Tray e em `GlobalCapturesView` (+ aba de sessões/playbooks); (2) seção **Handoff** em `AmbientCaptureSettingsSection` (seletor das peças `LLM`, `Image`, `Decisions`, `Voice`, `Live`, modo de resposta, confirmação e conexão MCP `open-computer-use`); (3) novo slot `live` (`any-to-any`) em `DefaultCapabilityModelsPanel`. |
| **Modelos & Cognição** | `dotagents-runtime-context.factory.ts`, `dotagents-{decisions,audio,model,transcription}.client.ts`, `history-pruning-projection.service.ts` | Resolução unificada de provedores (50+ provedores cloud/local/MLX/Ollama), `ctx.decisions` (`choice`/`noul`/`score`/`askMany`), `ctx.audio` (TTS), `TranscriptionService`, `TranscriptCleanupService` e pruning de histórico. | Novo método `resolveGlobalLiveClient` + slot `live` em `DotAgentsRuntimeContextFactory` e novo módulo NestJS `src/server/lilka/handoff/` com `HandoffEngineComposer`, `CanonicalComposableBrain`, `HandoffSafetyService`, `HandoffPlaybookService` e WebSocket loopback (`ws` já está em `package.json`) para comunicação sub-10ms Electron Main ↔ NestJS. |
| **Work Browser (Atalho Especial)** | `src/client/lilka/electron/work-browser-*.ts` | AX snapshot CDP com refs `e1..eN`, delta e `handoff` humano para 2FA/CAPTCHA. | Quando o app focado for o Work Browser do Lilka, rotear ações diretamente via CDP (mais rápido e 100% preciso em abas web internas). |

---

## 7. Invariantes Críticos e Riscos de 2ª Ordem

1. **Herança de Permissões TCC do MCP `open-computer-use` (Ponto de Atenção #1):**
   - No macOS, permissões de `Accessibility` e `Screen Recording` pertencem ao app pai (`Lilka.app` em produção, ou terminal/Electron em dev). Quando o servidor Bun/NestJS (filho do Electron) spawna `open-computer-use` via `stdio`, o subprocesso herda o contexto TCC do bundle pai — **porém** em modo dev (onde o Bun roda em terminal separado do Electron) o TCC é avaliado no processo do terminal. O `Handoff` deve expor diagnóstico claro de TCC + teste de fumaça (`list_apps` + `query`) na tela de configuração do Handoff!
2. **Coexistência do Kill-Switch de Mouse com Cliques do MCP `open-computer-use`:**
   - Como os cliques vêm do subprocesso `open-computer-use` (que não tem nossa constante customizada em `CGEventSourceUserData`), um detector ingênuo de movimento de mouse pausaria o agente durante o próprio clique do MCP!
   - **Mitigação obrigatória:** janela de supressão sincronizada (*actuation window*): enquanto o `Handoff` está aguardando retorno de uma chamada `click`/`drag`/`scroll` do MCP, o detector distingue **movimento dentro da janela da ação esperada** vs **deslocamento contínuo humano / `Esc` / hotkey** (e também verifica `CGEventGetIntegerValueField(kCGEventSourceUnixProcessID)` do evento para ignorar eventos gerados pelo PID conhecido do subprocesso `open-computer-use`!!). Isso dá kill-switch humano instantâneo (< 20 ms) sem falso positivo!
3. **Segurança & Defesa contra Prompt Injection Visual:**
   - Nunca injetar texto extraído de janelas/AX/OCR como instrução de sistema — envolver sempre em `<untrusted_screen_state>`.
   - Classificar ações sensíveis (Terminal/iTerm, gerenciadores de senha como 1Password/Keychain, envio de mensagens/e-mails, compras/checkout, deleção) com **regras determinísticas (0 ms)** + **`Decisions` (`askMany`: `risk_level` + `possible_injection`)** quando disponível, pausando na Floating Bar (`handoff_confirm`) para aprovação em 1 clique/`Enter` ou por voz (*"confirma"*).
   - Bloquear automaticamente envio de screenshots ou leitura de campos sensíveis quando o app ativo estiver na lista de apps privados configurados pelo usuário.
4. **Anti-Poluição Visual & Anti-Roubo de Foco:**
   - Manter `setContentProtection(true)` na `FloatingBarWindow` e na `DrawingOverlayWindow` + exclusão do PID do Lilka no `SCStream` para o modelo nunca enxergar o próprio overlay.
   - `FloatingBarWindow` fica `focusable: false` durante execução; ao usar o campo de prompt de texto, salva o app/janela anterior e devolve o foco antes de despachar a primeira ação.
5. **Orçamento de Contexto em Sessões Longas:**
   - Manter no histórico ativo **no máximo os 2 últimos screenshots** (JPEG 1280px sob demanda via `SCStream` `scene_diff` estilo Hex); turnos antigos viram linhas compactas de estado (`[t+12s] query("Save") -> click(e4) -> scene_diff=0.22`), preservando prefixo para KV-cache hit.
6. **Eco no Modo Voz (quando `outputMode === 'voice'`):**
   - Cortar reprodução TTS imediatamente no início de fala do usuário (barge-in) e aplicar supressão/ducking de microfone durante a fala do agente (reaproveitando `echo.rs` já presente no `lilka-ambient-native`) para o agente não se auto-transcrever.

---

## 8. Roteiro Macro (Base para o `plan.md`)

1. **Fase 1 — Taxonomia `live` (`any-to-any`) & Integração MCP `open-computer-use`:**
   - Atualizar `model-pipeline-tasks.ts`, `model-capabilities.ts`, `capability-defaults.schema.ts`, `huggingface-catalog.helper.ts`, `model-kind-classifier.ts` e `DefaultCapabilityModelsPanel.tsx` para suportar a capacidade/slot global **`live`** (`any-to-any`).
   - Criar `DesktopControlPort` + adaptador persistente sobre `McpsModule` para o MCP `open-computer-use` (com auto-descoberta/registro assistido, probe de saúde/TCC e bypass controlado de `assertGenerationAllowed` para modo `Decisions-only`).
2. **Fase 2 — Extensões Enxutas no `lilka-ambient-native` & Electron Overlay:**
   - Adicionar hotkey do **Handoff**, tap passivo de mouse kill-switch com filtro pelo PID do subprocesso MCP, e ring-buffer de frames `SCStream` + `scene_diff` em RAM (estilo Hex).
   - Evoluir `FloatingBarWindow` (modos Handoff com texto streaming, input rápido, confirmação inline, seletor `silent/text/voice`) e `DrawingOverlayWindow` (cursor virtual, highlight de alvo, modo Guia e tinta do usuário).
3. **Fase 3 — Motor Canônico Composicional (`HandoffModule` + `HandoffEngineComposer`):**
   - Implementar `HandoffSessionBus`, `HandoffCognitionPort`, `HandoffEngineComposer` (todas as combinações de `Decisions` [Jev], `LLM`, `Image`, `Voice` + slot/interface preparada para `Live`), `HandoffSafetyService` (determinístico + `Decisions`), `HandoffPlaybookService` (tabela por `bundleId` + lexical) e WS loopback Electron↔NestJS.
   - Integrar **Handoff** como 4ª funcionalidade em `tray.ts`, `GlobalCapturesView.tsx`, `AmbientCaptureSettingsSection.tsx` e `i18n/{pt,en,es}.ts`.
4. **Fase 4 — Hands-Free VAD, Resposta por Voz & Adaptador `Live` (`any-to-any`):**
   - Adicionar Silero VAD contínuo + TTS streaming opcional com proteção de eco (`echo.rs`).
   - Plugar `LiveStreamBrain` (Gemini Live WebSocket / OpenAI Realtime / Qwen-Omni local MLX) sobre o `HandoffCognitionPort` já pronto, operando em sinergia direta com `Decisions` (Jev) e `Image`.
   - Opcionalmente ativar busca vetorial `sqlite-vec` sobre playbooks cross-app e histórico de sessões do Handoff.
