# Análise de Gravações com FFmpeg e Whisper

## Visão Geral

Esta skill documenta o workflow completo para analisar gravações de tela (webm/mp4), extrair frames, analisar características de áudio, transcrever localmente com Whisper, e produzir um relatório completo. Tudo 100% gratuito e rodando localmente.

---

## Índice

1. [Ferramentas Necessárias](#1-ferramentas-necessárias)
2. [Pipeline de Análise Passo a Passo](#2-pipeline-de-análise-passo-a-passo)
   - 2.1. Extrair Metadados do Vídeo
   - 2.2. Extrair Frames (Quadros)
   - 2.3. Extrair Áudio
   - 2.4. Analisar Áudio
   - 2.5. Transcrever com Whisper
   - 2.6. Analisar Frames
   - 2.7. Sintetizar Relatório
3. [Referência FFmpeg](#3-referência-ffmpeg)
4. [Referência Whisper](#4-referência-whisper)
5. [Análise Técnica de Áudio](#5-análise-técnica-de-áudio)
6. [Exemplo Completo](#6-exemplo-completo)
7. [Troubleshooting](#7-troubleshooting)
8. [Exemplos de Prompt para Agentes](#8-exemplos-de-prompt-para-agentes)

---

## 1. Ferramentas Necessárias

### FFmpeg (processamento multimídia)

```bash
# Verificar se está instalado
ffmpeg -version
ffprobe -version

# Instalar via Homebrew (macOS)
brew install ffmpeg

# Instalar via apt (Debian/Ubuntu)
sudo apt update && sudo apt install ffmpeg -y
```

O FFmpeg é o canivete suíço multimídia. Usamos dois binários:
- `ffmpeg`: processamento/extração/conversão
- `ffprobe`: inspeção de metadados

### Openai-Whisper (transcrição local)

```bash
# Instalação recomendada (via pipx, isolado)
pipx install openai-whisper

# Ou via pip (em ambiente virtual)
pip install openai-whisper

# Verificar instalação e modelos disponíveis
whisper --help
```

Modelos disponíveis (do menor/mais rápido ao maior/mais preciso):

| Modelo     | Parâmetros | RAM   | Velocidade | Precisão |
|------------|-----------|-------|------------|----------|
| `tiny`     | 39M       | ~1GB  | ★★★★★      | ★★       |
| `base`     | 74M       | ~1GB  | ★★★★       | ★★★      |
| `small`    | 244M      | ~2GB  | ★★★        | ★★★★     |
| `medium`   | 769M      | ~5GB  | ★★         | ★★★★★    |
| `large`    | 1550M     | ~10GB | ★          | ★★★★★★   |
| `large-v3` | 1550M     | ~10GB | ★          | ★★★★★★★  |

**Recomendação**: comece com `base` para áudios curtos/limpos. Use `large-v3` quando precisar de máxima precisão (áudio com ruído, sotaques, termos técnicos).

### Outras ferramentas de análise (built-in no shell)

- `ffprobe`: metadados do vídeo/áudio
- `mediainfo` (opcional): metadados mais detalhados
- `sox`: análise espectral (alternativa ao ffmpeg)

---

## 2. Pipeline de Análise Passo a Passo

### 2.1. Extrair Metadados do Vídeo

Sempre comece inspecionando o arquivo original para saber codecs, resolução, duração, taxa de quadros:

```bash
ffprobe -v quiet -print_format json -show_format -show_streams input.webm
```

Isso retorna JSON completo com:
- **Formato**: duração, bitrate, tamanho
- **Stream de vídeo**: codec, resolução, FPS, pixel format
- **Stream de áudio**: codec, sample rate, canais, bitrate

**Comando simplificado para uso rápido:**

```bash
ffprobe -v quiet -show_entries stream=index,codec_name,codec_type,width,height,r_frame_rate,sample_rate,channels:format=duration,size -of default=noprint_wrappers=1 input.webm
```

### 2.2. Extrair Frames (Quadros)

Extrair imagens JPEG ou PNG do vídeo em intervalos regulares:

```bash
# Extrair 1 frame por segundo
ffmpeg -i input.webm -vf "fps=1" frames/frame-%02d.jpg

# Extrair frames em intervalos específicos (ex: a cada 500ms = 2 fps)
ffmpeg -i input.webm -vf "fps=2" frames/frame-%02d.jpg

# Extrair frame exato em um timestamp (ex: aos 2.5 segundos)
ffmpeg -i input.webm -ss 00:00:02.500 -vframes 1 frame-exato.jpg

# Extrair com qualidade controlada (JPEG qscale 1-31, menor = melhor)
ffmpeg -i input.webm -vf "fps=1" -qscale:v 2 frames/frame-%03d.jpg

# Extrair com resolução máxima preservando qualidade
ffmpeg -i input.webm -vf "fps=1,scale=-1:720" frames/frame-%02d.jpg

# Extrair frames no formato PNG (sem perdas, maior tamanho)
ffmpeg -i input.webm -vf "fps=1" frames/frame-%02d.png
```

**Parâmetros importantes:**
- `fps=N`: captura N frames por segundo
- `-ss hh:mm:ss.ms`: seek para timestamp específico
- `-vframes N`: número máximo de frames a extrair
- `-qscale:v`: qualidade JPEG (2-5 é ideal para análise)
- `-vf "scale=W:H"`: redimensiona antes de salvar

### 2.3. Extrair Áudio

```bash
# Extrair áudio como MP3 (compatível com Whisper)
ffmpeg -i input.webm -vn -acodec libmp3lame -ar 16000 -ac 1 audio.mp3

# Extrair como WAV (sem perdas, recomendado para Whisper)
ffmpeg -i input.webm -vn -acodec pcm_s16le -ar 16000 -ac 1 audio.wav

# Extrair mantendo codec original (opus de webm para ogg)
ffmpeg -i input.webm -vn -c:a copy audio.ogg

# Extrair com bitrate específico
ffmpeg -i input.webm -vn -acodec libmp3lame -b:a 128k audio.mp3
```

**Por que 16000 Hz mono?** O Whisper foi treinado com áudio amostrado a 16kHz. Fornecer áudio nesta taxa:
- Reduz processamento (menos dados)
- Mantém precisão máxima
- Elimina frequências irrelevantes para voz

### 2.4. Analisar Áudio

Use `ffmpeg` com `astats` ou a `sox` para extrair características espectrais:

**Duração:**
```bash
ffprobe -v quiet -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 audio.mp3
```

**Análise estatística completa (amplitude RMS, pico, zero-crossing rate):**
```bash
ffmpeg -i audio.mp3 -af "astats=metadata=1:reset=1" -f null -
```

**Espectrograma (imagem):**
```bash
ffmpeg -i audio.mp3 -lavfi showspectrumpic=s=800x400 spectrograma.png
```

**Frequência dominante em um ponto:**
```bash
# Extrai tom dominante usando detecção de frequência
ffmpeg -i audio.mp3 -af "astats=metadata=1:reset=ROWS" -f null - 2>&1 | grep "Mean frequency"
```

**Forma de onda (imagem):**
```bash
ffmpeg -i audio.mp3 -lavfi showwavespic=s=800x120 forma-de-onda.png
```

**Detecção de silêncio:**
```bash
ffmpeg -i audio.mp3 -af "silencedetect=noise=-30dB:d=0.5" -f null -
```

### 2.5. Transcrever com Whisper

**Comando básico:**
```bash
whisper audio.mp3 --model base --language pt
```

**Com opções úteis:**
```bash
whisper audio.mp3 \
  --model base \
  --language pt \
  --output_dir ~/Desktop/transcricao \
  --output_format txt \
  --verbose True
```

**Formatos de saída:**
- `txt`: texto puro
- `srt`: legendas (com timestamps)
- `vtt`: WebVTT (para web)
- `tsv`: tabela TSV (para planilhas)
- `json`: JSON estruturado (para processamento)

**Todos de uma vez:**
```bash
whisper audio.mp3 --model base --language pt --output_format all
```

**Para máxima precisão (áudio difícil, ruído, sotaques):**
```bash
whisper audio.mp3 --model large-v3 --language pt --output_format txt
```

**Com detecção de idioma automática:**
```bash
whisper audio.mp3 --model base
```
O Whisper detecta o idioma automaticamente (mas especificar `--language pt` é mais preciso para português).

**Arquivos gerados pelo Whisper:**
```
audio.txt         → transcrição pura
audio.srt         → legendas com timestamps
audio.vtt         → WebVTT
audio.tsv         → tabela
audio.json        → JSON completo com segmentos, timestamps, confiança
```

### 2.6. Analisar Frames

Após extrair os frames, analise cada imagem usando:
- **Leitura direta**: descreva o que vê (UI, texto, ícones, cores)
- **Comparação entre frames**: detecte mudanças (contadores, animações, transições)
- **OCR**: se necessário, use `tesseract` para extrair texto das imagens

**Dica**: crie um array associando cada frame ao seu timestamp:
- frame-01.jpg → 0.0s
- frame-02.jpg → 0.5s (se fps=2)
- frame-03.jpg → 1.0s

### 2.7. Sintetizar Relatório

Combine todas as informações em um relatório estruturado:

```markdown
## Análise da Gravação

### Informações Gerais
- **Duração**: X segundos
- **Resolução**: LARG×ALT
- **Codecs**: video/h264, audio/aac
- **FPS**: X

### O que mostra a tela
[Descrição frame a frame ou agrupada por mudanças significativas]

### Transcrição do Áudio
> "texto transcrito"

### Análise do Áudio
- **Duração**: Xs
- **Frequência dominante**: X Hz
- **Amplitude RMS**: X
- **Tipo**: voz / tom puro / silêncio / ruído

### Conclusão
[Síntese geral do que a gravação contém]
```

---

## 3. Referência FFmpeg

### Filtros de Vídeo (vf)

| Filtro | Descrição |
|--------|-----------|
| `fps=1` | 1 frame por segundo |
| `scale=1280:720` | Redimensiona |
| `scale=-1:720` | Mantém aspect, altura 720 |
| `crop=W:H:X:Y` | Recorta região |
| `drawtext=text='Hello':fontsize=24` | Insere texto |

### Filtros de Áudio (af)

| Filtro | Descrição |
|--------|-----------|
| `volume=2.0` | Aumenta volume |
| `silenceremove=start_periods=1:start_threshold=-50dB` | Remove silêncio inicial |
| `lowpass=f=3000` | Filtro passa-baixa (remove agudos) |
| `highpass=f=200` | Filtro passa-alta (remove graves/ruído) |
| `astats` | Estatísticas de amplitude/frequência |
| `showspectrum` | Espectrograma animado |
| `showwaves` | Forma de onda animada |

### Codecs Comuns

| Codec | Descrição | Uso típico |
|-------|-----------|------------|
| `libmp3lame` | MP3 | Áudio compactado |
| `pcm_s16le` | PCM WAV | Áudio sem perdas |
| `libopus` | Opus | Áudio em WebM |
| `libvpx-vp9` | VP9 | Vídeo em WebM |
| `h264` / `libx264` | H.264 | Vídeo MP4 |

---

## 4. Referência Whisper

### Modelos

```bash
# Listar modelos já baixados
ls ~/.cache/whisper/

# Baixar modelo específico (sem transcrever)
whisper --model large-v3 --language pt --output_format txt /dev/null 2>/dev/null || true

# Cache: ~/.cache/whisper/ (Linux/macOS)
```

### Opções Importantes

| Opção | Descrição | Exemplo |
|-------|-----------|---------|
| `--model` | Modelo a usar | `base`, `small`, `large-v3` |
| `--language` | Código do idioma | `pt`, `en`, `es`, `fr` |
| `--task` | Tarefa | `transcribe` (padrão) ou `translate` |
| `--output_dir` | Diretório de saída | `~/Desktop/saida` |
| `--output_format` | Formatos separados por vírgula | `txt,srt,json` |
| `--verbose` | Mostra progresso | `True` ou `False` |
| `--temperature` | Temperatura do decoder | `0.0` (determinístico) a `1.0` |
| `--condition_on_previous_text` | Usa contexto anterior | `True` (padrão) |
| `--initial_prompt` | Prompt inicial para contexto | `"Este é um diálogo informal."` |

### Idiomas Suportados (principais)

`pt` (português), `en` (inglês), `es` (espanhol), `fr` (francês), `de` (alemão), `it` (italiano), `ja` (japonês), `zh` (chinês), `ko` (coreano), `ru` (russo), `ar` (árabe)

---

## 5. Análise Técnica de Áudio

### Características Extraídas via ffmpeg astats

```
RMS amplitude:       → amplitude média (indica volume)
Peak amplitude:      → pico máximo
Zero crossings:      → taxa de zero-crossing (voz ~0.05-0.10, tom puro ~0.055)
Mean frequency:      → frequência média (voz 200-400Hz, tom puro = valor exato)
```

### Interpretação rápida

| Caractere | Voz | Tom Puro (sine) | Ruído | Silêncio |
|-----------|:---:|:----------------:|:-----:|:--------:|
| Espectro | Variável | Pico único | Largo | Plano |
| Amplitude RMS | Variável | Constante | Constante | ~0 |
| Zero-crossing | 0.05-0.12 | Constante | Alto | ~0 |
| Frequência dominante | 85-4000Hz | Valor fixo | Espalhado | N/A |

### Detectando tom puro

- Amplitude RMS constante (desvio < 5%)
- Frequência dominante consistente em todos os frames
- Zero-crossing rate constante (ex: 0.055 para 440Hz a 48kHz)
- Espectrograma mostra linha horizontal única

---

## 6. Exemplo Completo

### Script de análise em lote

```bash
#!/bin/bash
# analyze_recording.sh - Pipeline completo de análise

INPUT="$1"
OUTDIR="${2:-./analise_$(date +%Y%m%d_%H%M%S)}"
mkdir -p "$OUTDIR/frames"

echo "=== Análise de Gravação: $(basename "$INPUT") ==="
echo "Data: $(date)"
echo ""

# 1. Metadados
echo ">> [1/5] Extraindo metadados..."
ffprobe -v quiet -print_format json -show_format -show_streams "$INPUT" > "$OUTDIR/metadados.json"

# 2. Duração
DURATION=$(ffprobe -v quiet -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "$INPUT")
echo "   Duração: ${DURATION}s"

# 3. Extrair frames (1fps para até 30s, 0.5fps para maior)
if (( $(echo "$DURATION <= 30" | bc -l) )); then
  FPS=1
else
  FPS=0.5
fi
echo ">> [2/5] Extraindo frames (${FPS} fps)..."
ffmpeg -y -i "$INPUT" -vf "fps=${FPS}" -qscale:v 2 "$OUTDIR/frames/frame-%02d.jpg" 2>/dev/null

# 4. Extrair áudio
echo ">> [3/5] Extraindo áudio..."
ffmpeg -y -i "$INPUT" -vn -acodec pcm_s16le -ar 16000 -ac 1 "$OUTDIR/audio.wav" 2>/dev/null
ffmpeg -y -i "$INPUT" -vn -acodec libmp3lame -ar 16000 -ac 1 "$OUTDIR/audio.mp3" 2>/dev/null

# 5. Análise de áudio
echo ">> [4/5] Analisando áudio..."
ffmpeg -i "$OUTDIR/audio.wav" -af "astats=metadata=1:reset=1" -f null - 2>"$OUTDIR/audio_stats.txt"

# 6. Transcrição com Whisper
echo ">> [5/5] Transcrevendo com Whisper (modelo base)..."
whisper "$OUTDIR/audio.wav" --model base --language pt --output_dir "$OUTDIR" --output_format txt 2>/dev/null

echo ""
echo "=== Análise concluída ==="
echo "Resultados em: $OUTDIR"
ls -la "$OUTDIR/"
```

### Execução

```bash
chmod +x analyze_recording.sh
./analyze_recording.sh recording.webm
```

---

## 7. Troubleshooting

### Problema: Whisper não encontra o arquivo de áudio
- Use caminho absoluto
- Converte para WAV 16kHz mono primeiro
- Verifique permissões de leitura

### Problema: ffmpeg "Invalid data found when processing input"
- Arquivo pode estar corrompido
- Tente `ffmpeg -err_detect ignore_err -i input.webm ...`

### Problema: Memória insuficiente com Whisper large-v3
- Use modelo `base` ou `small`
- Feche outros programas
- Em máquinas com 8GB RAM, `base` é o limite prático

### Problema: Transcrição em inglês em vez de português
- Sempre especifique `--language pt`
- Se o áudio tiver muito ruído, Whisper pode errar o idioma

### Problema: Whisper instalado mas comando não encontrado
```bash
# Se usou pipx
pipx ensurepath
# ou execute diretamente
~/.local/bin/whisper audio.mp3
```

---

## 8. Exemplos de Prompt para Agentes

Quando usar esta skill para analisar uma gravação, utilize um prompt como:

> "Analise a gravação em [caminho]. Extraia os metadados, os frames (1fps), o áudio em WAV 16kHz mono. Execute a análise estatística do áudio com ffmpeg astats para determinar se é voz, tom puro ou silêncio. Transcreva com Whisper modelo base idioma pt. Depois sintetize um relatório markdown com: Informações Gerais, O que mostra a tela (frame a frame), Transcrição, Análise do Áudio e Conclusão."

---

*Skill gerada a partir da sessão prática de 01/07/2026 — instalação e uso de Whisper local, extração de frames com ffmpeg, análise espectral de áudio, e síntese automatizada de relatórios de gravação.*

