# Profiling: Desktop Ambient Capture — Global Voice Dictation, Annotated Screen Recording & Project Meetings (Hex → Lilka)

> **Escopo:** Levantamento técnico da arquitetura open-source do **Hex** (`anomalyco/hex`, v3.9.1, licença MIT) e da base atual do **Lilka** (macOS, Electron 41 + React 19 + NestJS/Fastify/Bun + SQLite/`sqlite-vec` + addons nativos Rust NAPI) para implementar ditado global por voz, gravação de tela com desenho/keyframes anotados e gravação de reuniões com detecção passiva, operados por uma **Floating Bar sob demanda (ativa apenas durante execução)** e conectados aos modelos multimodais globais configurados em Settings.

---

## 1. Objetivo e Regras de Produto

Substituir o fluxo manual de gravação do Lilka por uma camada desktop nativa no **macOS**, acionável por atalhos globais de teclado e Menu Bar Tray, com quatro pilares claros:

1. **Ditado Global por Voz (Fora de Projeto):** acionar por atalho em qualquer app do macOS, falar e receber o texto transcrito diretamente no cursor ativo, sem abrir a janela principal do Lilka.
2. **Gravação de Tela + Voz + Desenho Ao Vivo ("Annotate", Fora de Projeto):** gravar tela/janela com áudio (incluindo captura isolada de áudio de uma janela/app específico) enquanto o usuário desenha sobre a tela em tempo real; salvar prints/keyframes dos momentos desenhados (e de cliques/mudanças visuais/pistas faladas) junto ao vídeo e à transcrição com timestamps por palavra; executar **`imageInput`** e **`videoInput`** automaticamente usando os modelos globais de Settings e deixar na **área de transferência** um prompt pronto apontando para todos os arquivos salvos (transcrição, imagens, vídeo e análises) para colar em qualquer agente.
3. **Reuniões com Detecção Passiva (Vinculadas a Projeto):** detectar passivamente chamadas por atividade de microfone, app ativo, aba ou URL do navegador; ao detectar, abrir a Floating Bar perguntando se o usuário deseja gravar, **a qual projeto a reunião pertence** (obrigatório, mantendo compatibilidade com `RecordingsModule`) e qual recurso/app/janela terá seu áudio capturado isoladamente em dual-track (`Você` = microfone vs `Outros` = áudio isolado da janela/app da call).
4. **Floating Bar Sob Demanda + Modelos Globais de Settings:** a Floating Bar aparece **apenas quando há uma operação ativa** (ditando, gravando tela/anotando, oferta de reunião detectada, gravando reunião ou confirmação pós-captura), usando diretamente os slots globais de modelo já existentes em `Settings › Models › Padrões` (`transcription`, `audioInput`, `imageInput`, `videoInput`, `decisions`, `embeddings`, `support`).

---

## 2. Anatomia Técnica do Hex (`anomalyco/hex`, MIT, v3.9.1)

Inspeção direta do código-fonte de `anomalyco/hex` (clonado para auditoria local).

### 2.1 Arquitetura Geral e Invariantes do Hex

| Dimensão | Como o Hex implementa | Evidência no código-fonte (`anomalyco/hex`) |
| :--- | :--- | :--- |
| **Fila Prioritária de Transcrição** | Ditado global tem prioridade absoluta sobre transcrições em background (reuniões e capturas anotadas), mantendo baixa latência no acionamento por atalho. | `AGENTS.md`, `docs/streams.md`, `src/transcription/engine.rs` |
| **Captura de Áudio Lossless** | Thread de captura de áudio isolada de UI, inferência e paste; filas limitadas (`bounded`) com entrega FIFO em ordem de submissão. | `src/audio/`, `src/dictation/audio/` |
| **Isolamento de Áudio por Processo/App** | No macOS, Core Audio Process Tap (`CATapDescription::initMonoMixdownOfProcesses`) permite capturar apenas o áudio dos processos de um app específico (sem misturar músicas ou notificações do restante do sistema). | `src/meeting/macos/tap.rs`, `src/meeting/macos/system_audio.rs`, `src/meeting/audio_source/macos.rs` |
| **Privacidade & Retenção** | Áudio de ditado **nunca** é retido por padrão; logs nunca gravam texto ditado, URLs completas ou títulos de janelas; exclusões movem para Lixeira (nunca `rm`); diretórios `0700` e arquivos `0600`. | `AGENTS.md`, `docs/hex-annotation.md` |

### 2.2 Pilar 1 — Ditado Global, Hotkeys macOS, HUD e Injeção de Texto

1. **Captura Global de Teclado no macOS (`src/suppression/tap.rs`):**
   - Usa `CGEventTapCreate` em thread/runloop dedicado separando **key tap filtrante** (`KEY_MASK`) de **tap passivo de observação** (`OBSERVATION_MASK` + pointer/scroll). *Invariantes descobertas em produção:* filtrar cliques de mouse no tap principal quebra arrastar janelas entre monitores/Spaces (#1215); recriar Mach ports sem `CFMachPortInvalidate` faz o cursor travar (#2968); validar `CGEventSourceKeyState` em `COMBINED_SESSION_STATE` + `HID_SYSTEM_STATE` evita teclas presas após `Cmd+Tab`/`Cmd+Q` (#612).
   - Suporta Hold-to-Talk (segurar e soltar), Tap-to-Start/Stop (toggle), Cancel (`Esc`) e Paste Last.

2. **HUD Flutuante Não-Ativante (`src/rune_hud/macos.rs`):**
   - Posicionado no display sob o ponteiro do mouse (`NSEvent::mouseLocation()` + `NSScreen`), em nível `NSStatusWindowLevel` (`25`), visível apenas quando ativo.
   - Usa `NSWindowCollectionBehavior`: `CanJoinAllSpaces | Stationary | IgnoresCycle | FullScreenAuxiliary | CanJoinAllApplications` — aparece sobre apps em fullscreen sem roubar foco do app ativo e fora do `Cmd+Tab`.

3. **Injeção de Texto no App Ativo (`src/paste/macos.rs`, `src/paste/clipboard_restore.rs`):**
   - **Snapshot e Restauração do Clipboard:** captura todos os sabores (`NSPasteboard` via `PasteboardCopyItemFlavors`) **ignorando file promises** (`kPasteboardFlavorPromised` / `com.apple.pasteboard.promised-*`) para não disparar escrita de arquivos; injeta o texto, envia `Cmd+V`, aguarda janela de acomodação (`PasteSettleGate`) e restaura o clipboard original se nada novo foi copiado nesse intervalo.
   - **Fallbacks de compatibilidade:** *Typing Burst* para builds do Chromium que perdem `Cmd+V` em corrida com pasteboard; *Typing Paced* (caractere a caractere) para Remote Desktop / Apple Screen Sharing (`com.microsoft.rdc.macos`, `com.microsoft.windowsapp`, `com.apple.ScreenSharing`), que leem `Cmd+V` sintético como `"v"`.
   - **Pós-processamento e Limpeza Inteligente (`src/dictation/apple_cleanup.rs`, `src/apple_intelligence.swift`, `src/dictation/processor.rs`, `src/dictation/filler_words.rs`):** o Hex resolve erros de STT, pausas/hesitações e autocorreções faladas (*"terça, não espera, quarta"* → *"quarta"*) em **3 camadas complementares**:
     1. **Determinística (0 ms):** vocabulário protegido, substituições literais e remoção de hesitações por idioma (com proteção explícita contra falsos positivos multilíngues — ex.: `"um"` e `"er"` só saem em inglês porque `"um"` é palavra comum em português).
     2. **Apple Intelligence On-Device (macOS 26+, `FoundationModels`):** bridge Swift (`SystemLanguageModel(useCase: .general, guardrails: .permissiveContentTransformations)` + `LanguageModelSession`, `temperature: 0.2`, timeout rígido de `2 s`). Como o macOS descarrega o modelo ~6 s após o uso, `apple_cleanup/warmth.rs` mantém uma thread de *prewarm* disparando no início da gravação e a cada `5 s` enquanto o usuário fala — derrubando a latência pós-gravação para ~200–500 ms.
     3. **Guard Determinístico de Segurança (`rejection()` em `apple_cleanup.rs:301-620`) — peça-chave anti-alucinação:** antes de aceitar a saída de qualquer LLM, valida invariantes puras com **fail-open** para a transcrição original (registrando o motivo da recusa no histórico):
        - Limite de expansão (`<= 1.5× + 16 chars`, `<= 2× + 4 palavras`) e saída não vazia.
        - **Dígitos 100% preservados** (`digits(original) == digits(cleaned)`).
        - **Negações 100% preservadas** (contagem exata de negações; nenhum modelo pode inverter sentido).
        - **Orçamento de palavras novas** (`added <= dropped` e `added <= max(2, len/4)` — toda palavra adicionada deve substituir uma mal ouvida).
        - **Preservação de pessoa gramatical** (bloqueia pronomes de 1ª/2ª pessoa novos que denunciam resposta de assistente tipo *"Eu posso ajudar..."*).
        - **Bloqueio de resposta e preâmbulo** (`OPENERS` como `"Yes"`, `"Sure"`, `"Ok"` e `PREAMBLES` como `"Here's the cleaned transcript:"` ou `:` novo na primeira cláusula).
        - **Overlap mínimo (`>= 50%`) e anti-truncamento:** só aceita perder >50% do texto quando preserva a cauda após um marcador explícito de autocorreção (`"no wait"`, `"i mean"`, `"actually"`, `"scratch that"`).
     - Para modelos externos rápidos, o Hex ranqueia modelos de baixíssima latência e alta aderência ao protocolo (`processor.rs:296`: `gemini-3.1-flash-lite`, `claude-haiku-4-5`, `gpt-5.4-nano`, `gpt-4.1-mini/nano`, `gemini-2.5-flash-lite`), sempre sem reasoning/thinking estendido.

### 2.3 Avaliação de Modelos para Camada de Cleanup de Transcrição no Lilka

O macOS desta máquina (`macOS 27.3 arm64`) já suporta nativamente o framework **`FoundationModels`** (introduzido no macOS 26.0), e o Lilka já suporta todos os provedores cloud e Ollama local via `DotAgentsRuntimeContextFactory`. Comparativo para o slot global de **Limpeza de Transcrição (`transcriptCleanup`)**:

| Backend / Modelo | Latência típica | Custo | Offline / Privacidade | Qualidade PT-BR & Código | Papel Recomendado no Lilka |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Apple Intelligence (`FoundationModels`, macOS 26+)** | ~200–500 ms (com prewarm 5 s) | Zero | 100% on-device | Boa (PT-BR nativo no macOS 26+; janela 4.096 tokens; guardrails ocasionais cobertos por fail-open) | **Default nativo zero-custo/offline** no macOS 26+ (apenas ~30 KB de bridge Swift no addon, zero peso de modelo no bundle). |
| **Google (`gemini-2.5-flash-lite` / `gemini-3.1-flash-lite`, thinking minimal/off)** | ~250–450 ms | Muito baixo | Cloud | Excelente em PT-BR, pontuação, termos técnicos e autocorreções | Melhor equilíbrio custo × latência × qualidade PT-BR em cloud. |
| **Groq (`llama-3.1-8b-instant` / `llama-3.3-70b-versatile` / `qwen3-32b`)** | ~150–350 ms | Muito baixo | Cloud | Muito boa a excelente em PT-BR e código | Menor latência em cloud (ideal se o usuário já usa Groq para `transcription`). |
| **OpenAI (`gpt-4.1-nano` / `gpt-4.1-mini` / `gpt-5.4-nano`)** | ~300–550 ms | Baixo | Cloud | Excelente aderência ao formato sem preâmbulo | Alta estabilidade em listas enumeradas e jargão de engenharia. |
| **Anthropic (`claude-haiku-4-5`)** | ~350–650 ms | Baixo/Médio | Cloud | Excelente nuance em PT-BR e preservação fiel de intenção | Máxima fidelidade sem reescrever o estilo do usuário. |
| **Ollama Local (`qwen3:4b` / `gemma3:4b` / `llama3.2:3b`)** | ~300–800 ms (Apple Silicon) | Zero | 100% local | Muito boa (`qwen3:4b`/`gemma3:4b`) | Alternativa 100% local em Macs sem Apple Intelligence ativo (já suportado no Lilka). |

**Decisão arquitetural para o Lilka:** em vez de acoplar o cleanup apenas à Apple Intelligence (ou a um tagger neural restrito a inglês), oferecer um **estágio unificado `TranscriptCleanupService`** configurável globalmente em Settings com seleção de provedor (`Apple Intelligence on-device` **ou** qualquer modelo de texto do catálogo do Lilka, via novo slot global `transcriptCleanup` em `defaultCapabilityModels`), **sempre protegido pelo `CleanupSafetyGuard` bilíngue (PT-BR + EN)** e com fail-open garantido sob timeout estrito (`2 s` no ditado, `8 s` em blocos de captura/reunião).

### 2.4 Pilar 2 — Gravação de Tela + Voz + Desenho Ao Vivo ("Annotate")

1. **Máquina de Estados de Desenho (`src/capture_host/drawing.rs`):**
   - **Um único atalho governa o fluxo:** toque curto (`< 250 ms`) inicia/encerra a gravação; **segurar o atalho (`>= 250 ms`) durante a gravação** ativa tinta imediata com o movimento do cursor sem precisar clicar; soltar encerra o traço e mantém a gravação.
   - Botão de caneta na Floating Bar alterna modo `Pen` (clicar/arrastar desenha) até novo clique ou `Esc`.
   - **Exclusão de HUD (`src/capture_host/own_windows/hud_windows.rs`):** janelas da Floating Bar ficam fora da gravação de vídeo e do filtro de input.

2. **Classificação Geométrica de Traços (`crates/capture/src/sketch.rs`):**
   - Cada traço é salvo como vetor normalizado (`Stroke`: `t0`, `t1`, `fw`, `fh`, `pts`, `laser`, `pin`, `on` = rótulo AX sob o cursor).
   - Algoritmo geométrico puro agrupa traços próximos em `Mark` (`m1`, `m2`...) e classifica: `Circle` (shoelace + perímetro de Ramanujan), `Arrow` (haste + 1 ou 2 barbas), `Underline`, `Line`, `Tap`, `Pin`, `Mark`.

3. **Seleção Inteligente de Prints/Keyframes (`crates/capture/src/keyframes.rs`):**
   - **Prioridade 1 — Desenhos/Marcas (`group_marks`):** marcas feitas na mesma tela (diff de luminância 128×128 em volta da tinta `< 5%`, sem clique/drag intermediário, janela `<= 20 s` e `<= 12` traços) dividem um keyframe; qualquer clique ou mudança visual gera um novo print para manter cada desenho sobre sua tela exata.
   - **Prioridade 2 — Pistas Faladas Multilíngues (`SPOKEN_CUES`):** detecta palavras dêiticas com timestamp por palavra — incluindo **português** (`"agora"`, `"olha"`, `"olhe"`, `"veja"`, `"isto"`, `"isso"`, `"aí"`, `"ali"`, `"vê"`) e inglês (`"now"`, `"here"`, `"look"`, `"watch"`, `"this"`, `"that"`) — cortando keyframe quando há novidade visual (`>= 0.03`).
   - **Prioridade 3 — Cliques/Drags e Transições de Cena:** thumbnail de luminância `64×36` + diff por blocos `8×6` (4º maior bloco, imune a movimento isolado do cursor).
   - **Prioridade 4 — Cobertura de Lacunas:** insere keyframe se um trecho ultrapassar `100` palavras ou `35 s` com mudança visual.

4. **Auto-Crop, Estampagem, Contact Sheet e Bundle (`autocrop.rs`, `pipeline.rs`, `contact_sheet.rs`, `agent_context.rs`):**
   - Calcula crop por keyframe com base nas janelas + peso de tinta/cliques/scroll/cursor/mudanças visuais; estampa vetores e badges numerados (`①②③`) em `frames/frame-NN.png`, mantendo `frames-clean/` sem tinta.
   - Gera `contact-sheet.png` (armazenado como WebP leve em disco e disponibilizado como PNG para agentes/modelos) e `summary.md` intercalando texto falado por palavra com marcas e cliques (`#2 (0:09) ✎① circled "Save" · [clicked "Deploy"] "olha esse botão..."`).
   - Pacote em diretório atômico (rename atômico do `annotation.json` ao final) + inspeção sob demanda (`zoom` em torno de timestamp/marca e `frames` por intervalo).

### 2.5 Pilar 3 — Reuniões com Detecção Passiva & Dual-Track Isolado (`src/meeting/`, `src/microphone_activity/`)

1. **Detecção Passiva sem Abrir Microfone (`src/microphone_activity.rs`, `src/meeting/detection/`):**
   - Consulta metadados do Core Audio (`kAudioHardwarePropertyProcessObjectList` → `kAudioProcessPropertyIsRunningInput`, `kAudioProcessPropertyIsRunningOutput`, `kAudioProcessPropertyPID`, `kAudioProcessPropertyBundleID`) + URL da aba ativa do navegador.
   - **Catálogo de 50+ Apps e Domínios (`src/meeting/detection/catalog.rs`):** mapeia apps nativos (`Zoom`, `Teams`, `Slack`, `Discord`, `FaceTime`, `WhatsApp`, `Webex`, `Gather`, `Tuple`, `Signal`, `Telegram`, etc.) e domínios web (`meet.google.com`, `teams.microsoft.com`, `app.slack.com`, `whereby`, `jitsi`, `daily`, `livekit`, etc.).
   - **Estabilidade Diferenciada:** calls dedicadas exigem `~2 s` de microfone ativo; apps de chat que gravam mensagens de voz (`WhatsApp`, `Slack desktop`, `Telegram`, `Signal`, `BrowserCall` genérico) exigem `~20 s` (`requires_long_stability`) para evitar falsos positivos.
   - **Máquina de Estados (`detector.rs` + `watcher.rs`):** estados de snooze (`Clear → Offered → Kept | Stopped | TimedOut`), proteção contra micro-quedas Bluetooth, detecção de troca de call em navegador e encerramento automático quando a call libera o microfone/saída.

2. **Captura Dual-Track Auto-Regenerável por App/Janela (`src/meeting/capture.rs`, `src/meeting/macos/{tap,system_audio}.rs`):**
   - Duas threads supervisoras independentes com backoff (`500 ms → 5 s`): **Microfone (`Você`)** e **Processo/Janela alvo (`Outros`)** via Core Audio Process Tap (`CATapDescription::initMonoMixdownOfProcesses`) com `IOProc` lock-free escrevendo em SPSC ring buffer.
   - Watchdog contra ausência de callbacks (`3 s`) e silêncio digital contínuo (`15 s` de zeros quando o dispositivo de saída muda no macOS), recriando o tap em até `150 ms` via listeners nativos do Core Audio sem perder a reunião.

3. **Cancelamento de Eco em Nível de Sinal (`src/meeting/echo.rs`):**
   - Calcula energia em dB por janelas de `20 ms` em ambas as faixas, estima correlação de envelope e atraso (`-15` a `+60` frames, com decaimento de reverberação `8` frames) e classifica cada segmento do microfone como `Bleed` (descartado) ou `Local` (preserva *double-talk*). Algoritmo puramente matemático, sem modelo extra.

4. **Sanitização de Metadados & Interface para Agentes (`src/meeting/{speakers,notes,markdown,mcp}.rs`):**
   - `SpeakerName` remove sintaxe Markdown (`*`, `` ` ``, `[`, `]`, `<`, `>`, `\`), limita a 64 chars e impede impersonação de rótulos (`Você`, `Outros`, `Notes`, `Speaker N`) contra prompt injection.
   - Exporta transcrição em Markdown estruturado (`**Você** · 01:02` / `**Outros** · 01:08`), notas/capítulos (amostragem início/meio/fim `[…]`) e consulta por ferramentas (`list_meetings`, `search_transcripts`, `get_transcript`, `get_meeting_notes`, `get_chapters`).

---

## 3. Estado Atual do Lilka (Ground Truth no Repositório)

### 3.1 Infraestrutura Já Existente no Lilka (Reuso Direto)

| Camada | Artefato Verificado no Repositório | O que já está pronto |
| :--- | :--- | :--- |
| **Slots Globais de Modelos** | `src/shared/models/capability-defaults.schema.ts`, `src/client/lilka/features/console/views/SettingsView/tabs/DefaultCapabilityModelsPanel.tsx` | `UserSettingsEntity.defaultCapabilityModels` já separa e persiste globalmente: `transcription`, `audioInput`, `imageInput` (`ctx.vision`), `videoInput` (`ctx.videoInput`), `decisions`, `embeddings`, `imageGeneration`, `audioGeneration`, `videoGeneration`. |
| **Runtime Factory Multi-Provedor** | `src/server/lilka/models/application/services/dotagents-runtime-context.factory.ts`, `src/server/shared/dotagents/dotagents-{transcription,audio,video,image}.client.ts` | Resolve credenciais e provedores (OpenAI, Groq, Google Gemini nativo em áudio/vídeo/imagem, HuggingFace, OpenRouter, Ollama, OpenAI-compatible, `whisper-local`) em interface única `DotAgentsContext`. |
| **Tools Nativas Multimodais** | `src/server/lilka/tools/outbound/seed/dotagents-media-{image,audio,video}-tools.data.ts` | Já implementa `analyze_image`, `describe_image` (OCR + JSON estruturado), `compare_images`, `analyze_audio`, `analyze_video` (com fallback para transcrição). |
| **Transcrição & Audio Prompts** | `src/server/lilka/tools/application/services/{transcription,remote-transcription}.service.ts`, `audio-prompt.controller.ts`, `TranscriptionSettings.tsx` | Pipeline de upload `/api/audio-prompts`, gerenciamento de credenciais/provedores remotos e `WhisperModelStore`. |
| **Pipeline Nativo Rust NAPI** | `src/infrastructure/native/{harness-fs,computer-use}`, `src/infrastructure/tooling/{build-harness-fs,build-desktop-runtime}.ts` | Build automatizado `cargo build --locked --release` com cache por fingerprint e empacotamento em `dist-lilka-runtime/native/`. `lilka-computer-use` já usa frameworks públicos do macOS (`AXUIElement*`, `AXIsProcessTrusted`, `CGEvent*`, `post_key_to_pid`, `post_text_to_pid`). |
| **Observação OS macOS** | `src/client/lilka/electron/{history-observer,history-mac-context,history-mac-browser-context}.ts`, `src/assets/packaging/entitlements.mac.plist`, `electron-builder.yml` | Já detecta app em primeiro plano, janela ativa (`CGWindowID`), URL da aba ativa em Safari/Chromium/Dia via AppleEvents, lock/suspend (`powerMonitor`), e já declara `NSAppleEventsUsageDescription`, `NSAudioCaptureUsageDescription`, `NSMicrophoneUsageDescription` e `com.apple.security.automation.apple-events`. |
| **Gravações de Projeto & Triggers** | `src/server/lilka/recordings/`, `src/client/lilka/features/projects/views/sections/ProjectRecordingsSection.tsx`, `src/server/lilka/bootstrap/initialize-lilka-data-source.ts` | `RecordingEntity` (com `projectId`, `sources`), `RecordingResponseSchema` (já prevê `folderPath` e `hasTranscript`), disparo automático de `TriggerType.RECORDING_COMPLETE`, TTL por projeto (`recordingsTtlDays`) e migração aditiva automática em SQLite (`ensureAdditiveSqliteSchema`). |
| **Busca Vetorial Local** | `sqlite-vec` em `package.json` + `build-desktop-runtime.ts` | Extensão `vec0` já empacotada no runtime desktop para indexação semântica de transcrições e capturas. |

### 3.2 Diagnóstico das Limitações Atuais de Gravação

| Limitação Atual | Evidência no Código | Impacto |
| :--- | :--- | :--- |
| **1. Tudo acoplado a projeto e acionamento manual** | `RecordingSetupModal.tsx:53` exige projeto + seleção manual; zero uso de `Tray`, `globalShortcut`, `setIgnoreMouseEvents` ou `visibleOnAllWorkspaces` em `src/client/lilka/electron/`. | Não existe ditado fora do app, nem captura anotada fora de projeto, nem Floating Bar por atalho. |
| **2. Sem overlay de desenho nem prints dos momentos** | `recordingCapture.ts` grava apenas WebM via `MediaRecorder` sem overlay vetorial nem eventos de input. | Impossível desenhar sobre a tela e salvar prints vinculados aos momentos falados. |
| **3. Extração visual cega (teto de 6 frames / 18 s)** | `recording-upload.controller.ts:132` roda `ffmpeg -vf fps=1/3 -frames:v 6` e ignora `imageInput` e `videoInput`. | Corta gravações >18 s, perde o ponto exato de atenção do usuário e não produz análise automática nem prompt pronto no clipboard. |
| **4. Áudio de sistema quebrado no Electron macOS e misturado em 1 trilha** | `src/client/lilka/electron/main.ts:52-57` desabilita `MacCatapLoopbackAudioForScreenShare` por yielding silencioso; `recordingCapture.ts` mistura mic + loopback em um único `AudioContext`. | Não permite isolar áudio apenas de uma janela/app, nem separar `Você` vs `Outros` ou cancelar eco de alto-falante. |
| **5. `RemoteTranscriptionService` sem word-level timestamps e teto rígido de 25 MiB** | `remote-transcription.service.ts:28` não solicita `response_format=verbose_json` / `timestamp_granularities[]=word` e rejeita arquivos `> 25 MiB` sem chunking. | Impede alinhamento palavra↔desenho/keyframe e falha em reuniões longas em provedores cloud (Groq/OpenAI). |
| **6. Zero detecção passiva de reuniões** | Não há leitura de `kAudioProcessPropertyIsRunningInput`, catálogo de call apps nem fluxo de confirmação com escolha de projeto. | Usuário precisa lembrar e configurar cada reunião manualmente. |

---

## 4. Estratégia de Adaptação (Hex MIT → Lilka macOS)

### 4.1 Separação de Responsabilidades: Electron vs Rust NAPI

O Electron 41 atende perfeitamente as superfícies visuais (Tray, Floating Bar `panel` não-ativante e Overlay fullscreen de desenho), mas **não possui primitivas** para: (a) hotkeys globais com evento `keyup` / hold-to-talk / hold-to-draw `>= 250 ms`, (b) snapshot/restauração de todos os *flavors* do `NSPasteboard` + `Cmd+V`/typing fallback em outro app, (c) inspeção passiva de processos com microfone/saída ativos no Core Audio, e (d) captura isolada de áudio por processo/janela via `CATapDescription`.

Por isso, a arquitetura ideal combina **Electron multi-window** (UI React 19 usando o design system do Lilka) com um **addon Rust NAPI macOS (`lilka-ambient-native`)** seguindo exatamente o padrão de `src/infrastructure/native/{harness-fs,computer-use}` já compilado pelo projeto.

### 4.2 Matriz de Reaproveitamento do Hex (MIT)

| Módulo no Hex (`anomalyco/hex`) | Decisão | Aplicação no Lilka |
| :--- | :--- | :--- |
| `src/suppression/tap.rs` | **Portar (Rust NAPI)** | `CGEventTap` dual (key tap filtrante + observation tap passivo), `CFMachPortInvalidate` (#2968), verificação HID+Session (#612) para Hold-to-Talk e Hold-to-Draw. |
| `src/paste/{macos.rs,clipboard_restore.rs}` | **Portar (Rust NAPI)** | Snapshot de `NSPasteboard` pulando file promises, `Cmd+V` com settle gate + restauração segura, e fallbacks Chromium burst / RDP paced. |
| `src/microphone_activity.rs` + `src/meeting/macos/{tap,system_audio,listeners,ring}.rs` | **Portar (Rust NAPI)** | Lista apps usando microfone/saída (sem abrir mic) e captura áudio isolado de **um processo/app/janela específico** via `CATapDescription::initMonoMixdownOfProcesses` + SPSC ring buffer + watchdog 15 s de silêncio digital. |
| `src/meeting/echo.rs` | **Portar (Rust NAPI)** | Cancelamento de eco em janelas de 20 ms preservando *double-talk* entre `mic.wav` e `app.wav`. |
| `crates/capture/src/{sketch,keyframes,autocrop,contact_sheet,render,agent_context}.rs` | **Portar + Estender** | Classificação geométrica de traços, seleção de keyframes (marcas + cliques + `SPOKEN_CUES` PT/EN + diff 8×6), auto-crop, estampagem `①②③`, `contact-sheet` + **extensão Lilka:** enriquecimento automático via `imageInput`/`videoInput` e prompt no clipboard. |
| `src/meeting/detection/{detector,catalog}.rs` | **Portar para TypeScript** | Catálogo de 50+ apps/domínios, estabilidade 2 s vs 20 s, máquina de estados de snooze/call-switch/auto-stop integrando `history-mac-browser-context.ts` já existente no Lilka. |
| `src/dictation/{apple_cleanup.rs,apple_cleanup/warmth.rs,filler_words.rs}` + `src/apple_intelligence.swift` | **Portar + Estender (PT-BR + Multi-Modelo)** | Bridge Swift `FoundationModels` + prewarm a cada 5 s no addon macOS, somado ao **Guard Determinístico de Segurança (`CleanupSafetyGuard`)** estendido com negações, aberturas, preâmbulos e marcadores de autocorreção em **PT-BR + EN**, aplicado sobre **Apple Intelligence ou qualquer modelo rápido do Lilka**. |
| `src/meeting/speakers.rs` (`SpeakerName`) + `src/meeting/mcp.rs` | **Adaptar ao Lilka Harness** | Sanitização anti-prompt-injection de nomes/títulos + tools nativas no harness (`list_meetings`, `search_transcripts`, `get_transcript`, `get_meeting_notes`, `inspect_capture`, `zoom_capture_frames`). |
| `src/rune_ui/`, `src/rune_hud/`, `crates/router` (OpenCode-only) | **Descartar** | Substituir por Electron Floating Bar / Drawing Overlay (React 19) e handoff universal via **clipboard prompt** + envio nativo para projetos/chats do Lilka. |

---

## 5. Modelo de Domínio, Escopos e Fluxos

### 5.1 Matriz de Escopo, Storage e Modelos Globais

| Fluxo | Vínculo a Projeto | Storage em Disco (`0700`/`0600`) | Modelos Globais Usados (`defaultCapabilityModels`) | Entrega / Handoff |
| :--- | :--- | :--- | :--- | :--- |
| **Ditado Global (`dictation`)** | **Global (fora de projeto)** | Metadados/histórico no SQLite (7 dias default, com `rawText` + `processedText` + `cleanupObservation`); áudio **não** salvo por padrão. | `transcription` (ou `audioInput`) + **`transcriptCleanup`** (Apple Intelligence on-device ou modelo rápido global: Gemini Flash-Lite / Groq / GPT-4.1-nano / Haiku / Ollama) protegido por `CleanupSafetyGuard`. | Cola direto no cursor ativo do SO (restaurando clipboard) + Paste Last. |
| **Captura Anotada (`annotate`)** | **Global (fora de projeto)** | `~/.config/lilkatech/lilka/ambient/captures/<id>.lilka-capture/` (`annotation.json`, `summary.md`, `transcript.md`, `image-analysis.md`, `video-analysis.md`, `frames/`, `frames-clean/`, `contact-sheet.png`, `recording.webm\|mp4`, `audio.wav`). | `transcription` (word timestamps) + **`transcriptCleanup`** (pausas/autocorreções preservando timestamps) + **`imageInput` automático** nos keyframes/contact-sheet + **`videoInput` automático** no vídeo + `embeddings` (busca). | **Prompt pronto copiado automaticamente para o clipboard** com caminhos de transcrição, imagens, vídeo e análises + biblioteca global. |
| **Reunião (`meeting`)** | **Obrigatório (`projectId`)** — compatível com `RecordingEntity` | `~/.config/lilkatech/lilka/recordings/<projectId>/<recordingId>.meeting/` (e registro em `RecordingEntity`, visível em `Project › Recordings`, disparando `TriggerType.RECORDING_COMPLETE`). | `transcription` (chunked >25 MiB) + **`transcriptCleanup`** (por turno, preservando falante/timestamp) + `support` (notas/resumo/capítulos) + `embeddings` (`sqlite-vec`). | Salvo no projeto selecionado na confirmação da Floating Bar + consultável por agentes via tools/busca + botão de copiar prompt. |

### 5.2 Formato do Prompt Copiado Automaticamente ao Clipboard (Captura Anotada)

Ao finalizar uma captura anotada, o Lilka grava os artefatos, executa `transcription` + `imageInput` (se configurado) + `videoInput` (se configurado) e copia automaticamente para a área de transferência um prompt estruturado e autocontido:

```markdown
Analise a captura de tela anotada abaixo (gravada em 2026-12-23 18:15, duração 24s, app: Chrome).

Arquivos salvos:
- Resumo consolidado: ~/.config/lilkatech/lilka/ambient/captures/<id>.lilka-capture/summary.md
- Transcrição (com timestamps): ~/.config/lilkatech/lilka/ambient/captures/<id>.lilka-capture/transcript.md
- Contact sheet (todos os momentos marcados): ~/.config/lilkatech/lilka/ambient/captures/<id>.lilka-capture/contact-sheet.png
- Prints anotados por momento (3 frames): ~/.config/lilkatech/lilka/ambient/captures/<id>.lilka-capture/frames/
- Vídeo completo: ~/.config/lilkatech/lilka/ambient/captures/<id>.lilka-capture/recording.webm
- Análise visual automática (imageInput): ~/.config/lilkatech/lilka/ambient/captures/<id>.lilka-capture/image-analysis.md
- Análise de vídeo automática (videoInput): ~/.config/lilkatech/lilka/ambient/captures/<id>.lilka-capture/video-analysis.md

Resumo rápido:
- #1 (0:04) ✎① circled "Salvar" · "olha quando eu clico aqui o modal fecha sem validar"
- #2 (0:14) ✎① arrow → header · "e aqui em cima o contador não atualiza"
```

---

## 6. Restrições Críticas, Invariantes e Blast Radius

1. **Orçamento do Desktop Runtime (`115 MiB` no macOS):** verificado em `src/infrastructure/tooling/build-desktop-runtime.ts:99`. O addon Rust NAPI (`lilka-ambient-native`) deve permanecer `< 5 MiB` (LTO + strip), usando apenas frameworks públicos do macOS (`CoreGraphics`, `ApplicationServices`, `CoreAudio`, `CoreFoundation`, `AppKit`).
2. **Privacidade & Sanitização:** permissões `0700`/`0600` em disco; zero persistência de áudio de ditado por padrão; exclusões via `shell.trashItem`; sanitização obrigatória de títulos de janelas, URLs, OCR e rótulos de speakers antes de compor Markdown ou prompts.
3. **Permissões TCC macOS com Degradação Progressiva:** Microfone (ditado), Acessibilidade (hotkeys hold/release + auto-paste + label AX), Gravação de Tela (captura + overlay), Áudio do Sistema (`NSAudioCaptureUsageDescription`, captura isolada por janela/app). Cada módulo reporta status claro e orienta abertura da preferência correta do macOS.
4. **Gates de Engenharia do Lilka:** `dependency-cruiser.cjs` (hexagonal limpo sem ciclos runtime), `bun run check` (`check:runtime-policy`, `typecheck`, `lint`, `knip`, `depcruise`, `check-repo-health`), e compatibilidade retroativa total com `RecordingEntity` e `ProjectRecordingsSection.tsx`.
5. **Aviso de Licença MIT:** preservar atribuição MIT do Hex (`Copyright (c) 2026 Christopher Langton`) em `NOTICE` / `THIRD_PARTY_NOTICES` para os algoritmos portados de `anomalyco/hex`.
