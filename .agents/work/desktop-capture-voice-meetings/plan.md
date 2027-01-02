# Plano de Execução: Desktop Ambient Capture (macOS) — Ditado Global, Captura Anotada & Reuniões de Projeto

> **Base técnica:** [profiling.md](./profiling.md)  
> **Plataforma alvo:** macOS (Apple Silicon & Intel, macOS 14.2+ para Core Audio Process Tap)  
> **Princípios de escopo:**
> - **Floating Bar sob demanda:** visível apenas quando em execução (ditando, gravando tela/desenhando, oferta de reunião detectada, gravando reunião ou confirmação pós-captura), acionada via atalhos globais ou Menu Bar Tray.
> - **Separação de domínio:** **Ditado** e **Captura Anotada** são globais (fora de projeto); **Reuniões** são sempre vinculadas a um projeto (`projectId` obrigatório), compatíveis com `RecordingsModule` / `Project › Recordings`.
> - **Captura isolada por recurso:** suporte nativo a capturar áudio apenas do app/janela em uso via Core Audio Process Tap (`CATapDescription`).
> - **Modelos globais automáticos:** usa os slots já configurados pelo usuário em `Settings › Models › Padrões` (`transcription`, `audioInput`, `imageInput`, `videoInput`, `support`, `decisions`, `embeddings`) somados à camada configurável de **Limpeza de Transcrição (`transcriptCleanup`: Apple Intelligence on-device macOS 26+ ou qualquer modelo rápido do catálogo Lilka, sempre protegida por `CleanupSafetyGuard` PT-BR/EN)**, executando `imageInput` e `videoInput` automaticamente em capturas anotadas e copiando o prompt consolidado para a área de transferência.

---

## Arquitetura de Referência

```mermaid
flowchart LR
    subgraph NATIVE["Rust NAPI (macOS): lilka-ambient-native"]
        TAP["CGEventTap\nHold/Tap/Release"]
        CLIP["NSPasteboard + CGEvent\nSafe Paste & Restore"]
        AI_MAC["Apple Intelligence Swift Bridge\nFoundationModels + Warmth Prewarm"]
        MICW["CoreAudio Process Watch\nMic/Output Active Apps"]
        PTAP["CoreAudio Process Tap\n+ cpal Mic + echo.rs"]
        VIS["Geom Sketch + Keyframes\n+ Autocrop + Contact Sheet"]
    end

    subgraph ELEC["Electron Main & Janelas Efêmeras"]
        TRAY["Menu Bar Tray"]
        FBAR["Floating Bar Panel\n(Só quando ativo)"]
        OVL["Drawing Overlay\n(Click-through ↔ Ink)"]
    end

    subgraph NEST["NestJS Server (AmbientCaptureModule + RecordingsModule)"]
        DICT["DictationOrchestrator\n(Global + CleanupSafetyGuard)"]
        CLEAN["TranscriptCleanupService\n(Apple Intelligence / Modelo Rápido\n+ Guard PT-BR/EN Fail-Open)"]
        ANNO["AnnotatedCaptureService\n(Global + Auto imageInput/videoInput\n+ Clipboard Prompt)"]
        MEET["MeetingOrchestrator\n(Detecção Passiva + Escolha de Projeto\n+ RecordingEntity Compat)"]
        PIPE["Multimodal Pipeline\n(DotAgentsRuntimeContextFactory)"]
    end

    TAP --> ELEC
    MICW --> MEET
    ELEC <--> NEST
    PTAP --> NEST
    VIS --> ANNO
    DICT --> CLEAN
    ANNO --> CLEAN
    MEET --> CLEAN
    CLEAN --> AI_MAC
    CLEAN --> PIPE
    DICT --> CLIP
    ANNO --> CLIP
    NEST --> PIPE
```

---

## Fase 1 — Fundação Nativa macOS, Tray, Floating Bar Sob Demanda & Ditado Global

### Objetivo
Entregar ditado global por voz funcional sem abrir a janela do Lilka, com atalho de teclado (Hold-to-Talk e Tap-to-Start), Floating Bar efêmera (ativa apenas em execução), injeção segura de texto no cursor ativo com restauração do clipboard, e evolução do serviço de transcrição para suportar word-level timestamps e áudios longos (>25 MiB).

### Entregas Técnicas

#### 1.1 Addon Nativo Rust NAPI (`src/infrastructure/native/ambient-capture/`)
Criar novo crate `lilka-ambient-native` (seguindo `src/infrastructure/native/harness-fs/Cargo.toml` e `computer-use/Cargo.toml`: `napi v3`, `napi-derive`, `lto = true`, `strip = "symbols"`, apenas frameworks públicos macOS):
- **`src/hotkey_tap.rs`** *(portado de Hex `src/suppression/tap.rs`, MIT)*:
  - Thread dedicado com `CFRunLoop` e 2 taps: `KEY_MASK` filtrante + `OBSERVATION_MASK` passivo (sem interceptar cliques quando não desenhando).
  - `CFMachPortInvalidate` no `Drop` e verificação `COMBINED_SESSION_STATE && HID_SYSTEM_STATE`.
  - Emite eventos para Node via `ThreadsafeFunction`: `dictation_down`, `dictation_up`, `annotate_down`, `annotate_up`, `meeting_toggle`, `cancel`, `paste_last`.
- **`src/paste.rs`** *(portado de Hex `src/paste/{macos.rs,clipboard_restore.rs}`, MIT)*:
  - `pasteTextAtCursor(text, options)`: snapshot de `NSPasteboard` ignorando `kPasteboardFlavorPromised` / `FILE_PROMISE_FLAVORS`, escreve texto, dispara `Cmd+V` (com fallback *burst typing* para Chromium e *paced typing* para Remote Desktop/Screen Sharing), aguarda settle gate e restaura clipboard original caso `changeCount` não tenha mudado.
  - `copyTextToClipboard(text)` e `readActiveAppContext()` (bundleId, appName, pid, frontmost window title).
- **`src/audio_mic.rs`** *(usando `cpal` + resampler para 16 kHz mono WAV/PCM)*:
  - Captura lossless do microfone configurado com cálculo contínuo de RMS (para waveform da Floating Bar) e detecção de silêncio digital.
- **`src/apple_intelligence.rs` + `swift/AppleIntelligenceBridge.swift`** *(portado de Hex `src/apple_intelligence.swift` + `src/dictation/apple_cleanup/warmth.rs`, MIT)*:
  - Compilado opcionalmente via `build.rs` quando SDK macOS 26+ (`FoundationModels`) está disponível, com fallback runtime limpo (`availability()` retornando `available | device_not_eligible | not_enabled | model_not_ready | unsupported_macos`).
  - Usa `SystemLanguageModel(useCase: .general, guardrails: .permissiveContentTransformations)` + `LanguageModelSession`, `temperature: 0.2`, deadline rígido (`timeoutMs`, padrão `2000 ms` no ditado).
  - Expõe `prewarmAppleIntelligence()` (com *warmth hold* automático a cada `5 s` enquanto o usuário está gravando, evitando o unload de ~6 s do macOS!) e `cleanTranscriptWithAppleIntelligence(instructions, text, timeoutMs)`.
- **`src/permissions.rs`**:
  - Leitura real de status TCC macOS: `microphone`, `accessibility` (`AXIsProcessTrusted`), `screenRecording` (`CGPreflightScreenCaptureAccess`), `systemAudio` + helpers para abrir a seção exata em System Settings.
- **Build & Packaging:**
  - Criar `src/infrastructure/tooling/build-ambient-native.ts` (cache por SHA-256 fingerprint igual `build-harness-fs.ts`, saída em `output/native/ambient-capture/ambient-capture.node`).
  - Integrar em `src/infrastructure/tooling/build-desktop-runtime.ts` copiando para `native/ambient-capture.node` e validando permanência abaixo do teto de `115 MiB`.
  - Registrar atribuição MIT de `anomalyco/hex` em `NOTICE`.

#### 1.2 Melhorias na Camada de Transcrição do Lilka
- **`src/server/lilka/tools/application/services/remote-transcription.service.ts`:**
  - Solicitar `response_format=verbose_json` e `timestamp_granularities[]=word` + `timestamp_granularities[]=segment` (com fallback automático para `json` simples caso o provedor rejeite os parâmetros).
  - Retornar `words: Array<{ start: number; end: number; text: string }>` no contrato `AudioTranscriptionResult` (`transcription.service.ts`).
  - Adicionar **chunking automático** para arquivos `> 20 MiB` (dividindo WAV/PCM em fatias de `<= 25–30 s` com offset somado aos timestamps), eliminando o teto atual de 25 MiB.
- **`src/server/lilka/tools/application/services/transcription.service.ts`:**
  - Respeitar `defaultCapabilityModels.transcription` (e opção de usar `defaultCapabilityModels.audioInput` para ditado multimodal direto via `DotAgentsRuntimeContextFactory`).

#### 1.3 Camada de Limpeza Inteligente de Transcrição (`TranscriptCleanupService` + `CleanupSafetyGuard`)
Nova camada compartilhada por **Ditado (Fase 1)**, **Captura Anotada (Fase 2)** e **Reuniões (Fase 3)** em `src/server/lilka/ambient-capture/domain/cleanup/`:
- **Estágio 1 — Limpeza Determinística (0 ms):**
  - Substituições literais do usuário (`replacements`), preservação de termos do vocabulário (`ProtectedTerms`) e remoção de hesitações por idioma (portada de `filler_words.rs`, protegendo palavras válidas como `"um"` em português; em PT-BR remove apenas hesitações inequívocas como `"ãh"`, `"ééé"`, `"hmm"`).
- **Estágio 2 — Limpeza Semântica por Modelo (Configurável em Settings):**
  - **Provedores suportados no slot global de Cleanup:**
    1. **`apple_intelligence`** (on-device macOS 26+ via `lilka-ambient-native`, zero custo, com *warmth prewarm* a cada 5 s durante a fala e timeout de `2 s`).
    2. **`catalog_model`** (qualquer modelo rápido de texto já cadastrado no Lilka — ex.: `gemini-2.5-flash-lite`, `gemini-3.1-flash-lite`, Groq `llama-3.1-8b-instant` / `llama-3.3-70b-versatile`, `gpt-4.1-nano` / `gpt-4.1-mini`, `claude-haiku-4-5`, ou Ollama local `qwen3:4b`/`gemma3:4b` — via `DotAgentsRuntimeContextFactory` com `temperature: 0.2`, reasoning desabilitado/mínimo e `AbortSignal.timeout(2500)` no ditado / `8000` em blocos longos).
    3. **`auto`** (usa `catalog_model` se explicitamente escolhido pelo usuário; caso contrário usa `apple_intelligence` se disponível no macOS 26+, ou cai na camada determinística sem falhar).
    4. **`off`** (apenas estágio determinístico).
  - **Prompt conservador (`CLEANUP_INSTRUCTIONS`, adaptado de `apple_cleanup.rs` + suporte explícito a PT-BR):** corrige palavras mal ouvidas pelo contexto e vocabulário do usuário, elimina hesitações/pausas quebradas e resolve **autocorreções faladas** (*"terça, não espera, quarta"* → *"quarta"*, *"manda pro João, quer dizer, pro Pedro"* → *"manda pro Pedro"*), tratando o texto estritamente como conteúdo a limpar (nunca respondendo perguntas/pedidos nem adicionando preâmbulos).
- **Estágio 3 — `CleanupSafetyGuard` Determinístico Bilíngue (PT-BR + EN, portado e estendido de `apple_cleanup.rs:301-620`):**
  - Roda **sempre** sobre a saída do Estágio 2 (tanto Apple Intelligence quanto modelos cloud/Ollama). Se qualquer regra disparar, retorna a transcrição do Estágio 1 (**fail-open**) e grava `fallbackReason`:
    1. Saída vazia ou expansão excessiva (`> 1.5× + 16 chars` ou `> 2× + 4 palavras`).
    2. **Invariante de dígitos:** sequência exata de dígitos inalterada (`digits(orig) === digits(cleaned)`).
    3. **Invariante de negações (EN + PT-BR):** contagem exata de negações (`not/no/never/don't/...` + `não/nunca/jamais/nenhum/nenhuma/nada/ninguém/nem/sem`).
    4. **Orçamento de palavras novas:** `added <= dropped` e `added <= max(2, floor(len / 4))`.
    5. **Preservação de pessoa gramatical (EN + PT-BR):** bloqueia introdução de novos pronomes de 1ª/2ª pessoa (`I/you/we` + `eu/mim/meu/você/teu/nós`) que indiquem resposta de assistente.
    6. **Bloqueio de resposta/preâmbulo (EN + PT-BR):** rejeita aberturas novas (`yes/sure/ok/sim/claro/com certeza`) e preâmbulos (`here's the`, `cleaned transcript`, `aqui está`, `texto corrigido`, `transcrição corrigida`, ou `:` novo na primeira cláusula).
    7. **Overlap mínimo (`>= 50%`) + exceção segura de autocorreção:** só aceita redução `> 50%` quando mantém a cauda íntegra após um marcador explícito de autocorreção (`no wait`, `i mean`, `actually`, `scratch that`, `não espera`, `quer dizer`, `na verdade`, `esquece`, `ou melhor`, `peraí`, `desculpa`).

#### 1.4 Backend `AmbientCaptureModule` (Ditado & Settings Globais)
Criar `src/server/lilka/ambient-capture/` (arquitetura hexagonal compatível com `dependency-cruiser.cjs`, registrado em `app.module.ts`):
- **Entidades SQLite** (criadas automaticamente por `ensureAdditiveSqliteSchema`):
  - `DictationHistoryEntity`: `id`, `rawText`, `processedText`, `cleanupProfile`, `cleanupModel`, `cleanupLatencyMs`, `cleanupFallbackReason`, `appBundleId`, `appName`, `modelId`, `providerName`, `durationMs`, `status`, `createdAt` (retenção default 7 dias; sem caminho de áudio salvo por padrão).
- **Configuração Global (`UserSettingsEntity.ambientCaptureConfig` — coluna JSON aditiva + slot `transcriptCleanup` em `defaultCapabilityModels`):**
  - Atalhos (`dictationHotkey`, `dictationMode: 'hold' | 'toggle'`, `rawDictationHotkey`, `annotateHotkey`, `meetingToggleHotkey`, `pasteLastHotkey`), `cleanupMode: 'auto' | 'apple_intelligence' | 'catalog_model' | 'off'`, `cleanupSkipUnderWords` (default `0`), `vocabulary` (`Array<{ term: string; soundsLike?: string[] }>`), `replacements`, `meetingDetectionEnabled`, `meetingAppPolicies: Record<string, 'ask' | 'never'>`, `autoRunImageInput: true`, `autoRunVideoInput: true`, `clipboardPromptTemplate`.
  - **Separação global unificada em Settings:** os modelos continuam centralizados em `UserSettingsEntity.defaultCapabilityModels` (`transcription`, `audioInput`, `imageInput`, `videoInput`, `transcriptCleanup`, `support`, `decisions`, `embeddings`) — com opção `Apple Intelligence (On-Device)` integrada diretamente no seletor de Limpeza de Transcrição quando o macOS 26+ estiver disponível!
- **Serviços & Endpoints:**
  - `DictationOrchestratorService`: inicia *warmth prewarm* (quando Apple Intelligence ativo) ao abrir o microfone; ao encerrar, enfileira com prioridade máxima, transcreve via modelo global (`transcription` ou `audioInput`), executa `TranscriptCleanupService` (exceto no atalho *raw dictation*), grava em `DictationHistoryEntity` (`rawText` + `processedText` + observabilidade de cleanup) e atualiza `lastDictation` para Paste Last.
  - Endpoints Fastify (`/api/ambient/dictation`, `/api/ambient/events` SSE) + tRPC `ambientCaptureRouter` (`getConfig`, `updateConfig`, `getCleanupCapabilities`, `listDictations`, `deleteDictation`, `pasteLast`).

#### 1.5 Electron Tray, Floating Bar Sob Demanda & UI de Settings
- **`src/client/lilka/electron/ambient/tray.ts`:**
  - Ícone na Menu Bar macOS com menu rápido: Iniciar Ditado, Nova Captura Anotada, Gravar Reunião (Projeto…), Colar Último Ditado, Abrir Biblioteca Global, Configurações de Captura, Status de Permissões.
- **`src/client/lilka/electron/ambient/floating-bar.ts`:**
  - `BrowserWindow` dedicado (`frame: false`, `transparent: true`, `focusable: false`, `resizable: false`, `skipTaskbar: true`, `type: 'panel'`, `hasShadow: false`, `show: false`).
  - `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`, `setAlwaysOnTop(true, 'status')`, `setContentProtection(true)`.
  - **Lifecycle estritamente sob demanda:** criado pré-aquecido oculto; exibe (`showInactive()`) posicionado no display sob o ponteiro do mouse **apenas** quando entra em estado ativo (`dictating`, `processing`, `annotating`, `meeting-offer`, `meeting-recording`, `result-toast`) e oculta (`hide()`) automaticamente ao retornar para `idle`.
- **Entry React da Floating Bar (`src/client/lilka/features/ambient-capture/FloatingBarApp.tsx`):**
  - Rota leve `/#/floating-bar` (compartilhando tokens CSS do Lilka): exibe waveform RMS ao vivo, timer, modo ativo, botão `Cancelar (Esc)` e feedback efêmero de conclusão/erro.
- **Settings & Biblioteca Global:**
  - Nova seção em Personal Settings (`Settings › Capture & Voice` em `settings-navigation.ts`): painel de permissões TCC macOS com botões de acesso rápido, configuração de atalhos (incluindo *Raw Dictation* sem cleanup), **seletor de Limpeza de Transcrição (`Auto` / `Apple Intelligence On-Device` com indicador de disponibilidade macOS 26+ / `Modelo do Catálogo` com recomendações de baixa latência / `Desligado`)**, vocabulário/substituições, toggles de `imageInput`/`videoInput` automáticos, e card resumindo os modelos globais ativos com link direto para `Console › Models › Padrões` (onde também aparece o slot `transcriptCleanup`).
  - Aba/view global de Histórico de Ditados (fora de projetos) com visualização lado a lado de texto bruto vs texto limpo (e eventual motivo de fallback do guard), busca, cópia rápida e exclusão.

### Critérios de Validação — Fase 1
- `cargo test` em `src/infrastructure/native/ambient-capture/` cobrindo state machine de atalhos (hold vs tap vs cancel), filtros de file promises no clipboard, cálculo RMS e bridge `AppleIntelligence` (detecção de disponibilidade, timeout e *warmth* hold/drop).
- Testes unitários em `test/unit/server/lilka/ambient-capture/` validando:
  - `CleanupSafetyGuard` com corpus PT-BR + EN (preservação de dígitos, bloqueio de inversão de negações `"não"`/`"nunca"`/`"don't"`, bloqueio de resposta `"Claro! Aqui está:"`, aceitação legítima de autocorreções `"terça, não espera, quarta"` → `"quarta"` e `"manda pro João, quer dizer, pro Pedro"` → `"manda pro Pedro"`, fail-open sob timeout).
  - Chunking >25 MiB em `RemoteTranscriptionService`, fallback `verbose_json` → `json`, vocabulário/substituições, retenção 7 dias sem retenção de áudio.
- `bun run build:ambient-native && bun run build:desktop-runtime` passando com `coreBytes < 115 MiB`.
- `bun run check` verde (zero erros de `typecheck`, `biome`, `knip`, `depcruise`).
- Smoke E2E macOS: com janela principal fechada/minimizada, segurar atalho em um editor externo, ditar uma frase em português com pausa e autocorreção (*"vamos fazer deploy na terça, não espera, na quarta às 14 horas"*), soltar → Floating Bar aparece durante fala, Apple Intelligence (ou modelo rápido configurado) limpa para *"Vamos fazer deploy na quarta às 14 horas"* passando pelo `CleanupSafetyGuard`, cola no cursor e restaura o clipboard prévio.

---

## Fase 2 — Gravação de Tela + Desenho Ao Vivo ("Annotate"), `imageInput`/`videoInput` Automático & Prompt no Clipboard

### Objetivo
Permitir gravar tela ou janela (com voz e áudio isolado opcional do app/janela) enquanto o usuário desenha sobre a tela em tempo real, salvando prints anotados dos momentos desenhados + vídeo + transcrição com word timestamps em um bundle global (fora de projeto), rodando **`imageInput`** e **`videoInput`** automaticamente e deixando na área de transferência o prompt pronto apontando para todos os arquivos gerados.

### Entregas Técnicas

#### 2.1 Captura Isolada de Áudio por Janela/App & Motor Visual (Rust NAPI)
Expandir `src/infrastructure/native/ambient-capture/`:
- **`src/process_tap.rs` + `src/audio_ring.rs`** *(portado de Hex `src/meeting/macos/{tap,system_audio,listeners,ring}.rs`, MIT)*:
  - `listCapturableAudioSources()`: retorna lista de apps/janelas tocando ou abertos (`bundleId`, `pid`, `appName`, `windowTitle`, `cgWindowId`).
  - `startProcessAudioTap({ scope: 'app' | 'pid' | 'all', targetId })`: cria `CATapDescription::initMonoMixdownOfProcesses` (ou global excluindo PID do Lilka) + private aggregate device + `IOProc` lock-free escrevendo em ring buffer SPSC + listeners nativos de mudança de rota (`150 ms` debounce) + watchdog de silêncio digital (`15 s`).
- **`src/sketch.rs`** *(portado de Hex `crates/capture/src/sketch.rs`, MIT)*:
  - Classificação geométrica de traços normalizados em `Mark`: `Circle`, `Arrow`, `Underline`, `Line`, `Tap`, `Pin`, `Mark`.
- **`src/keyframes.rs` + `src/autocrop.rs` + `src/render_sheet.rs`** *(portado de Hex `crates/capture/src/{keyframes,autocrop,contact_sheet,render}.rs`, MIT)*:
  - `processCaptureVisuals(inputJson)`: recebe frames candidatos capturados durante a sessão (inclusive **snapshots instantâneos capturados no instante de cada desenho**), lista de `Stroke`/`Mark`, eventos de clique/drag/janela e `WordTiming[]`.
  - Aplica seleção prioritária de keyframes:
    1. Agrupamento de marcas na mesma tela (`SAME_SCREEN < 0.05` em grade 128×128; clique/mudança visual gera novo print).
    2. Cliques e transições de cena (diff 8×6 imune ao cursor).
    3. Pistas faladas PT/EN (`"agora"`, `"olha"`, `"olhe"`, `"veja"`, `"isto"`, `"isso"`, `"aí"`, `"ali"`, `"now"`, `"here"`, `"look"`, `"watch"`).
    4. Cobertura de lacunas (`>100` palavras ou `>35 s`).
  - Executa auto-crop inteligente, estampa tinta vetorial + badges `①②③` em `frames/frame-NN.png`, salva placas limpas em `frames-clean/`, gera `contact-sheet.webp` (disco) e `contact-sheet.png` (handoff para modelos/agentes).

#### 2.2 Electron Fullscreen Drawing Overlay & Máquina de Estados Hold-to-Draw
- **`src/client/lilka/electron/ambient/drawing-overlay.ts`:**
  - `BrowserWindow` transparente cobrindo exatamente o display/janela gravado (`enableLargerThanScreen: true`, `hasShadow: false`, `focusable: false`, `alwaysOnTop: true`, nível acima de apps e abaixo da Floating Bar, `setContentProtection(false)` opcional ou renderização vetorial limpa fora do vídeo para preservar `frames-clean/`).
  - **Modo padrão:** `setIgnoreMouseEvents(true, { forward: true })` (usuário clica e navega normalmente nos seus apps).
  - **Máquina de estados (portada de Hex `src/capture_host/drawing.rs`):**
    - Toque curto (`< 250 ms`) no atalho Annotate → inicia/finaliza gravação.
    - **Segurar o atalho (`>= 250 ms`) durante gravação** → ativa `setIgnoreMouseEvents(false)` e desenha imediatamente seguindo o cursor; soltar finaliza o traço, **dispara snapshot imediato do frame naquele instante** (`captureInstantFrame`) e retorna a click-through.
    - Botão **Caneta / Seta / Laser / Pin / Flag ⚑** na Floating Bar → alterna desenho persistente por clique/arrasto até novo clique ou `Esc`.
  - Consulta rótulo de acessibilidade sob o cursor no início do traço (`on` via `lilka-computer-use` `ax.rs` com timeout curto `<= 80 ms`, sem travar o traço).
- **Seleção rápida de alvo & áudio isolado antes/no início da captura:**
  - Por padrão, captura imediata do display sob o cursor + microfone (fricção zero igual Hex), com seletor rápido na Floating Bar/Tray para escolher **uma janela específica** e/ou **áudio isolado apenas daquela janela/app** (usando `process_tap.rs`).

#### 2.3 Backend `AnnotatedCaptureService` — Bundle Global, `imageInput`/`videoInput` Automático & Clipboard Prompt
- **Estrutura atômica do bundle** em `~/.config/lilkatech/lilka/ambient/captures/<unix-ms>-<rand>.lilka-capture/` (`0700`/`0600`):
  ```text
  <id>.lilka-capture/
    annotation.json      # publicado por último via rename atômico (formatVersion: 1)
    summary.md           # timeline consolidada + caminhos de todos os artefatos
    transcript.md        # transcrição completa com timestamps
    image-analysis.md    # saída automática do modelo global imageInput (quando configurado)
    video-analysis.md    # saída automática do modelo global videoInput (quando configurado)
    frames/              # prints anotados (frame-01.png, frame-02.png...) com tinta e ①②③
    frames-clean/        # prints limpos correspondentes sem tinta
    contact-sheet.png    # grade visual numerada #1, #2...
    recording.webm       # vídeo gravado (ou .mp4)
    audio.wav            # trilha de áudio 16 kHz mono
  ```
- **Pipeline Automático Pós-Stop (`AnnotatedCaptureService.finalize`):**
  1. Persiste `recording.webm` e `audio.wav` no diretório de staging.
  2. Executa transcrição via modelo global (`defaultCapabilityModels.transcription`, com word timestamps) — ou `audioInput` se configurado — e aplica `TranscriptCleanupService` nos segmentos de texto de `transcript.md` / `summary.md` preservando `rawWords` para alinhamento exato com keyframes/marcas.
  3. Invoca `processCaptureVisuals` (Rust NAPI) gerando `frames/`, `frames-clean/`, `contact-sheet.png` e alinhando `WordTiming` com `Mark[]` e cliques (`agent_context` em TS).
  4. **Enriquecimento Automático `imageInput` (em paralelo):** se `defaultCapabilityModels.imageInput` estiver configurado (e toggle `autoRunImageInput !== false`), chama `ctx.vision` (`DotAgentsRuntimeContextFactory`) passando `contact-sheet.png` e até 6 keyframes anotados com marcas para gerar `image-analysis.md` (descrição objetiva de cada marca `✎①`, OCR visível, elemento de UI destacado).
  5. **Enriquecimento Automático `videoInput` (em paralelo):** se `defaultCapabilityModels.videoInput` estiver configurado (e toggle `autoRunVideoInput !== false`), chama `ctx.videoInput` (`DotAgentsRuntimeContextFactory`) enviando o vídeo gravado + resumo das marcas para gerar `video-analysis.md` (fluxo temporal, animações, estados intermediários e correlação áudio+tela).
  6. Gera `summary.md` consolidando metadados, linha do tempo `#N (M:SS) ✎① ...`, trechos de análise e **lista de caminhos absolutos** de todos os artefatos.
  7. Publica `annotation.json` via rename atômico e persiste índice em `AnnotatedCaptureEntity` (tabela global sem `projectId`).
  8. **Copia automaticamente o prompt estruturado para a área de transferência** (`copyTextToClipboard`) apontando explicitamente para os caminhos de `summary.md`, `transcript.md`, `contact-sheet.png`, `frames/`, `recording.webm`, `image-analysis.md` e `video-analysis.md`, e exibe confirmação efêmera na Floating Bar (`Prompt copiado! Cole em qualquer agente` + botões `[Abrir pasta]` `[Ver no Lilka]`).
  - *Resiliência:* se `imageInput` ou `videoInput` falharem ou não estiverem configurados, o bundle e o prompt no clipboard **ainda concluem com sucesso** indicando apenas os artefatos gerados (nunca bloqueia nem perde a gravação).

#### 2.4 Biblioteca Global de Capturas Anotadas (Fora de Projeto)
- View global no Hub/Console (`Captures`) listando todas as capturas anotadas com preview do `contact-sheet.png`, timeline clicável de keyframes/marcas, player de vídeo, abas de `Transcrição`, `Análise de Imagem`, `Análise de Vídeo`, botão **Copiar Prompt para Agente**, botão **Enviar para Projeto/Chat do Lilka** e exclusão segura via `shell.trashItem`.

### Critérios de Validação — Fase 2
- Testes Rust (`cargo test`) em `sketch.rs` (circle/arrow/underline/pin), `keyframes.rs` (agrupamento de marcas na mesma tela vs mudança de tela, `SPOKEN_CUES` PT-BR `"olha"`/`"agora"`/`"aqui"`), `autocrop.rs` e `render_sheet.rs` (PNG/WebP validados).
- Testes unitários/integração NestJS (`test/integration/server/lilka/ambient-capture/annotated-capture.integration.test.ts`):
  - Pipeline completo com mocks de `transcription` (word timestamps), `ctx.vision` (`imageInput`) e `ctx.videoInput` (`videoInput`) validando geração atômica do bundle, todos os arquivos em disco com permissão `0600`, falha parcial degradando graciosamente, e formato exato do prompt copiado para o clipboard.
- `bun run check` + `bun run build:desktop-runtime` verdes (`< 115 MiB`).
- Smoke E2E macOS: acionar atalho Annotate sobre um app externo, falar em português enquanto segura o atalho para circular 2 elementos em telas diferentes, finalizar → verificar `frames/frame-01.png` e `frame-02.png` com tinta vermelha + badges, `contact-sheet.png`, `image-analysis.md`, `video-analysis.md` e `Cmd+V` colando o prompt completo com todos os caminhos reais.

---

## Fase 3 — Reuniões com Detecção Passiva, Captura Isolada por App/Janela & Integração com Projetos

### Objetivo
Detectar chamadas de forma 100% passiva (microfone + app + aba/URL), perguntar ao usuário via Floating Bar se deseja gravar, **a qual projeto a reunião pertence** e qual app/janela terá o áudio capturado isoladamente em dual-track (`Você` vs `Outros`) com cancelamento de eco, salvando a reunião dentro do projeto selecionado com total compatibilidade com `RecordingsModule` / `Project › Recordings`.

### Entregas Técnicas

#### 3.1 Detector Passivo de Reuniões (`src/server/lilka/ambient-capture/domain/meetings/`)
- **`meeting-catalog.ts`** *(portado de Hex `src/meeting/detection/catalog.rs`, MIT)*:
  - Catálogo de 50+ apps nativos macOS (`us.zoom.xos`, `com.microsoft.teams2`, `com.tinyspeck.slackmacgap`, `com.hnc.Discord`, `com.apple.FaceTime`, `net.whatsapp.WhatsApp`, `com.webex.meetingmanager`, `com.gather.GatherV2`, `app.tuple.app`, etc.) e domínios web (`meet.google.com`, `teams.microsoft.com`, `app.slack.com`, `whereby.com`, `meet.jit.si`, `daily.co`, `livekit`, etc.).
  - Flag `requiresLongStability`: `2 s` para apps/sites dedicados de call; `20 s` para apps de chat com áudios curtos (`WhatsApp`, `Slack desktop`, `Telegram`, `Signal`, `BrowserCall` genérico).
- **`meeting-detector.ts`** *(portado de Hex `src/meeting/detection/detector.rs`, MIT)*:
  - Recebe polling passivo (`1 s`) do Electron Main combinando:
    1. `listActiveMicrophoneApps()` (CoreAudio `kAudioProcessPropertyIsRunningInput` — zero acesso ao áudio).
    2. `historyMacContext()` + `historyMacBrowserOrigin()` (reusando diretamente `src/client/lilka/electron/history-mac-browser-context.ts` já existente no Lilka para identificar `meet.google.com`, `teams.microsoft.com`, etc.!).
  - Estados de snooze: `Clear → Offered → Kept | Stopped | TimedOut`, proteção contra troca rápida de dispositivo Bluetooth, detecção de troca de call no navegador e detecção de fim de call (`CALL_ENDED_AFTER`).
  - Quando a estabilidade é atingida para um app/site com política `'ask'` (padrão), emite evento `meeting.offer` com `{ offerId, sourceLabel, bundleId, pid, url, windowTitle, suggestedAudioScope: { type: 'app', bundleId, pid } }`.

#### 3.2 Fluxo de Confirmação & Gravação na Floating Bar
- **Card de Oferta na Floating Bar (`meeting-offer`):**
  - Aparece discretamente no topo/canto sem roubar foco:
    - Título: *"Reunião detectada em \<Google Meet / Zoom / Teams…\>"*
    - **Seletor obrigatório de Projeto:** dropdown com os projetos cadastrados no Lilka (pré-selecionado no último projeto usado em reuniões ou vazio exigindo seleção explícita antes de iniciar — botão **Gravar** só habilita com `projectId` selecionado!).
    - **Seletor de Áudio Isolado:** pré-selecionado em *"Apenas áudio de \<App/Janela detectada\>"* (CoreAudio Process Tap isolado por PID/app), permitindo alternar para outra janela/app aberto ou áudio completo do sistema.
    - Ações: `[Gravar Reunião]` `[Agora não]` `[Nunca perguntar para este app]`.
- **Início Manual pelo Tray / Atalho:**
  - Abre o mesmo mini-painel compacto na Floating Bar pedindo **Projeto (obrigatório)** + **App/Janela de áudio isolada** + Microfone.
- **Estado Gravando Reunião (`meeting-recording`):**
  - Exibe nome do projeto + app capturado + timer + medidores RMS duplos (`Você` / `Outros`) + alerta de silêncio digital + controles `[Mutar Mic]` `[Pausar]` `[Parar & Transcrever]`.
  - **Auto-Stop Assistido:** quando o app da call libera o microfone/saída pelo período de graça, exibe aviso reversível (`Chamada encerrada — finalizando em 10s` `[Continuar gravando]` `[Finalizar agora]`).

#### 3.3 Captura Dual-Track Isolada, Cancelamento de Eco & Persistência Compatível com Projetos
- **Captura Dual-Track (`src/infrastructure/native/ambient-capture/src/meeting_capture.rs` + `echo.rs`):**
  - Grava simultaneamente em clock monotônico compartilhado:
    - `mic.wav` (`16 kHz` mono — faixa `Você`).
    - `source.wav` (`16 kHz` mono — faixa `Outros`, capturada isoladamente via `CATapDescription::initMonoMixdownOfProcesses` no processo/janela selecionado, excluindo o próprio Lilka).
  - Roda `echo.rs` *(portado do Hex MIT)* em janelas de `20 ms` para classificar segmentos do microfone como `Bleed` (eco de alto-falante, suprimido da transcrição de `Você`) ou `Local` (fala real, preservando *double-talk*).
- **Transcrição, Notas & Persistência em `RecordingsModule`:**
  - Transcreve `mic.wav` (`Você`) e `source.wav` (`Outros`) separadamente usando `TranscriptionService` (com chunking automático >25 MiB e timestamps), aplica `TranscriptCleanupService` por turno (removendo hesitações e resolvendo autocorreções com `CleanupSafetyGuard` e orçamento de `8 s` por lote, preservando timestamps e rótulo do falante) e intercala em turnos cronológicos (`**Você** · 01:02` / `**Outros** · 01:08`).
  - Sanitiza todos os metadados externos (título da janela, nome do app, URL) com `sanitizeExternalLabel` antes de gerar `transcript.md` e chamar o modelo global (`support`/`model`) para gerar título + resumo executivo + capítulos/decisões (`notes.md`).
  - **Compatibilidade com `RecordingEntity` (`src/server/lilka/recordings/domain/entities/recording.entity.ts`):**
    - Adicionar colunas aditivas nullable/defaulted em `RecordingEntity` (migradas automaticamente por `ensureAdditiveSqliteSchema`):
      - `kind: 'screen' | 'meeting'` (default `'screen'`)
      - `bundleDir: string | null` (ex.: `<recordingId>.meeting/` dentro de `recordings/<projectId>/`)
      - `audioScope: { mode: 'app' | 'window' | 'system'; label: string; bundleId?: string } | null`
      - `summary: string | null`
    - Salvar mix reproduzível (`recording.m4a` ou `.webm` leve) + `mic.wav` + `source.wav` + `transcript.md` + `notes.md` + `meeting.json` no diretório do projeto (`recordings/<projectId>/`), criar o registro em `RecordingEntity`, respeitar `project.recordingsTtlDays`, e disparar `TriggerType.RECORDING_COMPLETE` (com contexto rico incluindo resumo e caminhos!).
  - **`ProjectRecordingsSection.tsx`:** renderizar badge `Reunião` + fonte isolada (`Áudio: Zoom` / `Google Meet`) + resumo + visualizador de transcrição por falante (`Você`/`Outros`) + botão **Copiar Prompt para Agente** e **Enviar para Chat**.

### Critérios de Validação — Fase 3
- Testes unitários de `meeting-detector.ts` e `meeting-catalog.ts`: estabilidade 2 s (Zoom/Meet) vs 20 s (WhatsApp/Slack desktop), snooze `Offered → TimedOut → re-offer`, troca de aba/call, auto-stop com cancelamento (`KeepRecording`), exigência de `projectId` obrigatório.
- Testes Rust (`cargo test`) em `echo.rs` (bleed puro descartado vs *double-talk* preservado com lag real) e `audio_ring.rs` (SPSC lock-free sob contenção).
- Testes de integração NestJS (`test/integration/server/lilka/vertical/recordings-and-acp-registry.integration.test.ts` + novo `meeting-recording.integration.test.ts`): criação de reunião vinculada a projeto, persistência compatível em `RecordingEntity`, listagem em `recordingRouter.listByProject`, disparo de `TriggerType.RECORDING_COMPLETE`, sanitização de prompt injection em títulos/rótulos.
- `bun run check` + `bun run build:desktop-runtime` verdes.
- Smoke E2E macOS: abrir Google Meet ou Zoom com microfone ativo → Floating Bar oferece gravação após 2 s com áudio pré-selecionado no processo da call e pede o projeto → selecionar projeto, gravar com música tocando em outro app (confirmando que a música **não** vaza em `source.wav`!) → encerrar e conferir transcrição `Você`/`Outros` + resumo dentro de `Project › Recordings`.

---

## Fase 4 — Tools Nativas do Harness, Busca Semântica (`sqlite-vec`) & Inspeção `zoom`/`frames`

### Objetivo
Tornar reuniões de projeto e capturas anotadas cidadãos de primeira classe para todos os agentes e Lines do Lilka, com busca híbrida (lexical + vetorial via `sqlite-vec`) e inspeção sob demanda de frames de alta densidade (`zoom`), além de polimento final de observabilidade e retenção.

### Entregas Técnicas

#### 4.1 Indexação Semântica (`sqlite-vec` + `ctx.embeddings`)
- Ao finalizar uma reunião ou captura anotada, se `defaultCapabilityModels.embeddings` estiver configurado, chunkar `transcript.md` + `summary.md` + `notes.md` e indexar vetores em tabela dedicada (`ambient_chunks_vec` via `sqlite-vec` já empacotado) com filtro opcional por `projectId` (para reuniões) ou `scope = 'global'` (para capturas anotadas).
- Fallback determinístico: busca lexical/FTS5 (BM25 + acento-insensível) sempre funciona mesmo sem modelo de embeddings configurado.

#### 4.2 Tools Nativas do Lilka (`src/server/lilka/tools/outbound/seed/dotagents-ambient-capture-tools.data.ts`)
Criar pack `ambient-capture` (read-only, registrado no catálogo de Progressive Discovery do Lilka):
- **`list_meetings({ projectId?, since?, until?, query?, limit? })`:** lista reuniões gravadas (respeitando escopo do projeto ativo quando executado dentro de um projeto, ou todas no escopo global).
- **`search_meeting_transcripts({ query, projectId?, meetingId?, limit? })`:** busca híbrida (BM25 + vetorial) retornando trechos com timestamps e falante (`Você`/`Outros`).
- **`get_meeting_transcript({ meetingId, start?, end?, speaker?, maxChars?, cursor? })`:** leitura paginada de transcrição e `get_meeting_notes({ meetingId })`.
- **`inspect_capture({ captureIdOrPath, includeMarks? })`:** lê `summary.md`, `annotation.json`, `image-analysis.md` e `video-analysis.md` de uma captura anotada.
- **`zoom_capture_frames({ captureIdOrPath, at?, mark?, spanSec?, frames? })`:** gera sob demanda uma grade densa de frames (12–24 frames) em `<bundle>/zoom/` em torno de um timestamp, frase falada ou marca `m1`/`①` para que o agente inspecione animações ou detalhes finos.

#### 4.3 Retenção, Higiene e Observabilidade
- Sweep automático de retenção no startup e a cada hora:
  - Ditados expirados (>7 dias configurável).
  - Capturas anotadas: opção de podar `recording.webm` e `audio.wav` antigos preservando `frames/`, `contact-sheet.png`, `summary.md` e `annotation.json` (padrão do Hex!).
  - Reuniões: respeitam `project.recordingsTtlDays` e excluem via Lixeira (`shell.trashItem`).
- Hardening de logs (`localHttpLogRedaction`): garantir que nenhum texto ditado, transcrição ou URL completa apareça em `lilka-main.log` ou logs Pino.

### Critérios de Validação — Fase 4
- Testes de integração das novas tools (`list_meetings`, `search_meeting_transcripts`, `get_meeting_transcript`, `inspect_capture`, `zoom_capture_frames`) garantindo isolamento de `projectId`, paginação, fallback BM25 sem embeddings e bloqueio de path traversal.
- Testes de retenção e redação de logs (nenhum vazamento de conteúdo ditado nos logs).
- Suíte completa de verificação do repositório:
  - `bun run check` (`check:runtime-policy`, `typecheck`, `lint`, `knip`, `depcruise`, `check-repo-health`)
  - `bun run build:desktop-runtime` (validando orçamento `< 115 MiB` macOS)
  - `bun run test` (regressão completa de recordings, transcription, user-settings, tools e ambient-capture).

---

## Resumo do Blast Radius & Ordem de Execução

| Ordem | Fase | Principais Arquivos Novos / Editados | Valor Entregue ao Usuário |
| :---: | :--- | :--- | :--- |
| **1** | **Nativo macOS + Floating Bar + Ditado Global + Cleanup Guarded** | `src/infrastructure/native/ambient-capture/` (incl. `AppleIntelligenceBridge.swift`), `src/client/lilka/electron/ambient/{tray,floating-bar}.ts`, `remote-transcription.service.ts`, `src/server/lilka/ambient-capture/` (incl. `TranscriptCleanupService` + `CleanupSafetyGuard`), `Settings › Capture & Voice` + slot `transcriptCleanup` | Ditar por atalho em qualquer app macOS sem abrir o Lilka, com limpeza automática (Apple Intelligence ou modelo rápido) protegida contra alucinação, colando no cursor com clipboard intacto. |
| **2** | **Tela + Desenho Ao Vivo + Auto `imageInput`/`videoInput` + Clipboard Prompt** | `drawing-overlay.ts`, `sketch.rs`, `keyframes.rs`, `autocrop.rs`, `render_sheet.rs`, `AnnotatedCaptureService`, `CapturesView` | Gravar tela + voz + desenhar ao vivo (fora de projeto), salvar prints + análises automáticas de imagem/vídeo e já ter o prompt pronto no `Cmd+V` para qualquer agente. |
| **3** | **Reuniões Passivas + Áudio Isolado por Janela/App + Projetos** | `process_tap.rs`, `echo.rs`, `meeting-detector.ts`, `meeting-catalog.ts`, `MeetingOrchestrator`, `RecordingEntity` (extensão aditiva), `ProjectRecordingsSection.tsx` | Detecção passiva de calls, Floating Bar pergunta se grava e qual projeto, captura só o áudio da janela/app da call, salva no projeto com transcrição `Você`/`Outros` e resumo. |
| **4** | **Tools Nativas + Busca `sqlite-vec` + Zoom** | `dotagents-ambient-capture-tools.data.ts`, `AmbientSearchService`, `RetentionService` | Agentes do Lilka pesquisam reuniões, inspecionam capturas anotadas e dão zoom em momentos específicos sob demanda. |
