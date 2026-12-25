# Findings & Delivery Walkthrough — Captura Ambiente, Ditado, Anotação Visual e Reuniões (macOS)

## 1. Resumo da Entrega

Implementamos no Lilka uma camada completa de captura ambiente para macOS inspirada no `anomalyco/hex` (MIT, atribuição adicionada em `NOTICE`), integrada diretamente à arquitetura global de modelos do Lilka (`Console › Models › Padrões`) e compatível com `Project › Recordings`.

### Componentes Implementados

1. **Módulo Nativo Rust NAPI + Swift (`src/infrastructure/native/ambient-capture/`)**
   - `lilka-ambient-native` (`output/native/ambient-capture/ambient-capture.node`, **1.90 MiB**, `strip = false` para manter alinhamento de 8 bytes do `__LINKEDIT` exigido pelo `dyld` no macOS 27+, embutido no `dist-lilka-runtime/native/ambient-capture.node`).
   - Bridge Swift unificada (`swift/AppleIntelligenceBridge.swift` + `swift/ScreenRecorderBridge.swift` via `build.rs`): Apple Intelligence on-device weak-linked (`FoundationModels`) com pré-aquecimento (`Warmth`) de 5 s e gravador de tela nativo via `ScreenCaptureKit` (`SCStream`) + `AVAssetWriter` H.264 `.mp4` excluindo o PID do Lilka (sem acionar compartilhamento de tela do sistema).
   - `CGEventTap` filtrante com máquina de estados pura (`hotkey_tap.rs`) sincronizado com o contrato canônico em `hotkey-dispatch.ts` e `Esc` em dois estágios (sai do Lápis e cancela a sessão).
   - Colagem com snapshot/restauração de `NSPasteboard` e fallback para Remote Desktop (`paste.rs`), executada diretamente no processo GUI do Electron Main (dono da permissão de Acessibilidade), e sonda de permissões TCC (`permissions.rs`).
   - Captura nativa de microfone 16 kHz mono WAV com RMS ao vivo (`audio_mic.rs`), ring buffer SPSC lock-free (`audio_ring.rs`), observador passivo de processos CoreAudio (`coreaudio_watch.rs`), Core Audio Process Tap (`CATapDescription::initMonoMixdownOfProcesses`) dual-track sincronizado (`process_tap.rs`) e supressor de eco (`echo.rs`).
   - Pipeline de captura visual (`visual_capture.rs`): classificador geométrico de traços, seletor de keyframes com cues PT-BR/EN + diff de cena 8×6, renderizador PNG anotado + `contact-sheet.png`.

2. **Modelos Globais, Transcrição & Camada de Limpeza (`src/shared/models/`, `src/server/lilka/`)**
   - Novo slot global `transcriptCleanup` (`Limpeza de Transcrição`) em `capability-defaults.schema.ts`, `model-pipeline-tasks.ts`, `DefaultCapabilityModelsPanel.tsx` e `i18n/{pt,en,es}.ts`.
   - Upgrade de `RemoteTranscriptionService` e `TranscriptionService` para `verbose_json` com `word` e `segment` timestamps (fallback automático em HTTP 400/422) e chunking PCM16 WAV automático (`<= 18 MiB`) para reuniões longas (`> 25 MiB`).
   - `TranscriptCleanupService` em 3 estágios: determinístico seguro (`stripSafeFillers` preservando `"um"` em português + vocabulário + substituições), LLM (`auto` / `apple_intelligence` / `catalog_model` / `off`) e guarda determinística bilíngue fail-open (`CleanupSafetyGuard` em `cleanup-safety-guard.ts`).

3. **Backend NestJS & CLI (`src/server/lilka/ambient-capture/` + `src/cli/commands/meetings.ts`)**
   - `AmbientCaptureModule`: entidades `DictationHistoryEntity` e `AnnotatedCaptureEntity`, SSE hub (`AmbientEventsService`), `AmbientSettingsService`, `DictationOrchestratorService` (fallback para checkpoints Whisper locais já instalados e sem retenção de áudio bruto em disco).
   - `AnnotatedCaptureService`: grava inicialmente em `~/.agents/captures/<slug>.lilka-capture` (com contrato JSON alinhado ao `visual_capture.rs`, gerando `contact-sheet.png`, `frames/`, `frames-clean/`, classificação geométrica de marcas `①`/`②`, análises automáticas `imageInput`/`videoInput` e prompt estilo Hex copiado para a área de transferência). `assignCaptureProject` move o bundle atomicamente para `<projeto>/.agents/captures/` e atualiza o prompt copiado.
   - `MeetingOrchestratorService`: inicia gravação automaticamente quando uma chamada é detectada de forma passiva (ou via atalho/menu), grava em `~/.agents/meetings/<id>.lilka-meeting`, gera `transcript.md`, `notes.md`, `meeting.json` e prompt estilo Hex copiado para a área de transferência. `assignMeetingProject` move o bundle para `<projeto>/.agents/meetings/`, registra em `Project › Recordings`, dispara `TriggerType.RECORDING_COMPLETE` e atualiza o prompt copiado.
   - CLI rápido zero-boot `lilka meetings` (`src/cli/commands/meetings.ts`): `list`, `show <id|latest> --md [--from mm:ss] [--to mm:ss]` e `search [--meeting <id>] "<words>"` lendo diretamente de `~/.agents/meetings` e `<projeto>/.agents/meetings`.
   - Pack de 6 ferramentas nativas somente-leitura (`ambient-capture`): `list_meetings`, `search_meeting_transcripts`, `get_meeting_transcript`, `get_meeting_notes`, `inspect_capture`, `zoom_capture_frames`.

4. **Camada Desktop Electron & Interface React (`src/client/lilka/`)**
   - `AmbientDesktopController` executa captura de microfone (com `systemPreferences.askForMediaAccess('microphone')`), gravação `ScreenCaptureKit`, colagem automática e cópia de prompt diretamente no Electron Main, com contrato de eventos validado por `hotkey-dispatch.ts`.
   - `DotScopeCanvas` (`DotScopeCanvas.tsx`): matriz de pontos orgânica (27×7) inspirada no `dot_scope` do Hex, reativa ao RMS em tempo real e com varredura suave durante processamento.
   - `FloatingBarWindow` & `FloatingBarApp`: cápsula escura minimalista estilo Hex no topo direito (apenas matriz de pontos + timer no ditado e em repouso na reunião; hover na reunião exibe `Parar`), cápsula compacta no topo central para Annotate (timer, **Lápis** e **Parar**), e card unificado pós-finalização (`save_destination`) para escolher entre manter em `~/.agents` ou mover para `<projeto>/.agents` (idêntico para Annotate e Reuniões).
   - `DrawingOverlayWindow` & `DrawingOverlayApp`: camada abaixo da Floating Bar (`'pop-up-menu'`, nível `0`) dedicada ao **Lápis**; ao soltar o traço, dispara captura imediata do print e faz fade-out suave do traço na tela ao vivo (450 ms de pausa + 550 ms de desaparecimento), mantendo o traço gravado e numerado nos prints finais.
   - `AmbientMenuTray` (Menu Bar macOS) e observador passivo integrando `historyMacBrowserOrigin`.
   - Rotas chromeless `/floating-bar` e `/drawing-overlay` em `AppShell.tsx`.
   - `Settings › Captura & Voz` (`AmbientCaptureSettingsSection.tsx`), biblioteca global (`?view=captures` — `GlobalCapturesView.tsx`) e `Project › Recordings` (`ProjectRecordingsSection.tsx`).

---

## 2. Evidências de Validação

| Gate / Verificação | Resultado | Evidência |
|---|---|---|
| Rust unit tests (`cargo test`) | **PASS** | `12 passed (2 suites, 0.03s)` incluindo teste de `Esc` em 2 estágios |
| Binário nativo (`build:ambient-native`) | **PASS** | `output/native/ambient-capture/ambient-capture.node` (`1.90 MiB`), `dlopen` validado em Bun e Electron |
| Smoke real macOS (`ScreenCaptureKit` + Apple Intelligence) | **PASS** | `Apple Intelligence: available`; gravação `SCStream` H.264 `.mp4` real (`26 frames`, `147,686 bytes`); `Electron` com `accessibility: true`, `screenRecording: true` |
| Testes unitários + integração ambient + hotkey + CLI meetings | **PASS** | `22 pass, 0 fail (174 expect() calls)` incluindo geração nativa de `contact-sheet.png` + `① circled region`, movimentação `~/.agents` → `<projeto>/.agents` e `lilka meetings show/search` |
| Regressão recordings, i18n, capability, transcription | **PASS** | `172 pass, 0 fail (29,612 expect() calls)` incluindo paridade PT/EN/ES |
| Lint & TypeScript (`biome` + `bun run typecheck`) | **PASS** | `0 errors, 0 warnings` nos 17 arquivos alterados; `tsc --noEmit` exit `0` |
| Codegen tRPC (`bun run generate`) | **PASS** | `52` routers, `564` procedures geradas em `src/client/lilka/trpc/server.ts` |
| Arquitetura & Dead Code (`depcruise` + `knip`) | **PASS** | `0` violações em 3,441 módulos; `Knip found no issues` |
| React Doctor & Fallow (arquivos alterados) | **PASS** | React Doctor `100/100 (0 errors, 0 warnings)`; `0` violações Fallow nos arquivos alterados |
| Build Desktop Runtime (`build:desktop-runtime` + `test:desktop-runtime`) | **PASS** | `Desktop runtime smoke passed (core 85.8 MiB, Copilot 263.2 MiB)` incluindo `native/ambient-capture.node` |
| Build Electron + Vite (`ELECTRON=true vite build`) & CLI (`build:cli-runtime`) | **PASS** | `dist/`, `dist-electron/{main,preload}.js` e `dist-lilka-cli` (`22.33 MiB`) compilados com sucesso |
| Validação E2E zero-mock com modelos reais no banco (`lilka.db`) | **PASS** | Banco configurado com `whisper-local / cohere_transcribe_2` (mesmo STT Metal do Hex, idioma `pt`, vocabulário importado + `Lilka`), `kilo-gateway / upstage/solar-mini-4-5-free` (`transcriptCleanup` + notas), `kilo-gateway / particle-ai/particle-1:free` (`imageInput` + `videoInput` com `capabilitiesManualOverride: 1`), `kilo-gateway / nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` (`audioInput`) e `typesafe / jev-latest` (`decisions`). Ditado real 22s (`2.67s`, `cohere_transcribe_2` + `upstage/solar-mini-4-5-free` `1.49s`, `Liuca` → `Lilka`, WAV apagado); Annotate real 49s (`3` keyframes, `2` marcas geométricas `① circled region` + `② underlined`, `image-analysis.md` `5,434` chars + `video-analysis.md` `3,077` chars via `particle-1:free`, move atômico para `<projeto>/.agents/captures`); Reunião real dual-track (`cohere_transcribe_2` `Você`/`Outros`, `8` turnos, `assessWavEchoJson`, notas `upstage/solar-mini-4-5-free`, move para `<projeto>/.agents/meetings`, `RecordingEntity` criada, busca e `lilka meetings list/show/search` exit `0`) |
