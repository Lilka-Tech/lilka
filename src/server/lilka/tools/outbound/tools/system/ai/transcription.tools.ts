import { Injectable } from '@nestjs/common';
import type { VideoTranscriptionResult } from '@/server/lilka/tools/application/services/transcription.service';
import { TranscriptionService } from '@/server/lilka/tools/application/services/transcription.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';

@Injectable()
export class TranscriptionToolsProvider {
  constructor(private readonly transcriptionService: TranscriptionService) {}

  build(): Record<string, ToolDefinition> {
    return {
      list_transcription_models: {
        name: 'list_transcription_models',
        description:
          'Inspect supported local Whisper checkpoints, verified availability and download progress. Read-only: never downloads, installs or changes the user preference. Missing weights require an explicit user download in Console > Transcription.',
        group: 'ai',
        parametersSchema: { type: 'object', properties: {}, additionalProperties: false },
        execute: async () => ({ configuration: await this.transcriptionService.getConfiguration(), models: await this.transcriptionService.models.list() }),
      },
      transcribe_audio: this.transcribeAudio(),
      transcribe_video: this.transcribeVideo(),
    };
  }

  private transcribeAudio(): ToolDefinition {
    return {
      name: 'transcribe_audio',
      description:
        'Transcribe a local audio file with the backend selected in Console > Transcription. Remote transcription sends the file to the explicitly configured provider and returns text, with segments when supplied. Local Whisper requires ffmpeg and a downloaded checkpoint. An explicit model override selects local Whisper.',
      group: 'ai',
      parametersSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Absolute or workspace-relative path to the audio file.' },
          model: {
            type: 'string',
            enum: ['tiny', 'base', 'small', 'medium', 'large', 'large-v2', 'large-v3'],
            description:
              'Optional explicit override of the user-selected local Whisper model. If omitted, uses Console > Transcription (local base only when no preference exists). The checkpoint must already be installed and verified; inspect list_transcription_models first.',
          },
          language: {
            type: 'string',
            description: 'Optional BCP-47 language code (e.g. pt, en). Recommended for Portuguese accuracy.',
          },
        },
        required: ['path'],
      },
      execute: async (args: { path: string; model?: 'tiny' | 'base' | 'small' | 'medium' | 'large' | 'large-v2' | 'large-v3'; language?: string }) => {
        return this.transcriptionService.transcribeAudio(args);
      },
    };
  }

  private transcribeVideo(): ToolDefinition {
    return {
      name: 'transcribe_video',
      description:
        'Analyze a local video file: probe metadata, transcribe its audio track with the backend selected in Console > Transcription, and optionally extract representative frames for visual review. Set mode to audio_only to skip frame extraction. Video probing and extraction require ffmpeg. Local transcription also requires Whisper; remote transcription uses the configured provider. When frames are included, they are returned to the model as images for multimodal analysis.',
      group: 'ai',
      parametersSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Absolute or workspace-relative path to the video file (webm, mp4, mov, mkv, etc.).' },
          model: {
            type: 'string',
            enum: ['tiny', 'base', 'small', 'medium', 'large', 'large-v2', 'large-v3'],
            description:
              'Optional explicit override of the user-selected local Whisper model. If omitted, uses Console > Transcription (local base only when no preference exists). The checkpoint must already be installed and verified; inspect list_transcription_models first.',
          },
          language: {
            type: 'string',
            description: 'Optional BCP-47 language code (e.g. pt, en). Recommended for Portuguese accuracy.',
          },
          mode: {
            type: 'string',
            enum: ['audio_only', 'audio_and_frames'],
            description: 'audio_only transcribes the soundtrack. audio_and_frames also extracts JPEG frames for visual analysis. Default: audio_and_frames.',
          },
          maxFrames: {
            type: 'number',
            description: 'Maximum number of frames to extract when mode is audio_and_frames. Default: 8, max: 24.',
          },
          fps: {
            type: 'number',
            description: 'Optional frame extraction rate. If omitted, adapts to video duration.',
          },
        },
        required: ['path'],
      },
      execute: async (args: {
        path: string;
        model?: 'tiny' | 'base' | 'small' | 'medium' | 'large' | 'large-v2' | 'large-v3';
        language?: string;
        mode?: 'audio_only' | 'audio_and_frames';
        maxFrames?: number;
        fps?: number;
      }) => {
        return this.transcriptionService.transcribeVideo(args);
      },
      toModelOutput: ({ output }: { toolCallId: string; input: unknown; output: unknown }) => {
        const result = output as VideoTranscriptionResult;
        const metadataLines = [
          `Arquivo: ${result.sourcePath}`,
          `Duração: ${result.metadata.durationSeconds ?? 'desconhecida'}s`,
          `Resolução: ${result.metadata.width ?? '?'}x${result.metadata.height ?? '?'}`,
          `Áudio: ${result.metadata.hasAudio ? (result.metadata.audioCodec ?? 'sim') : 'ausente'}`,
          `Modo: ${result.mode}`,
        ];

        const transcriptBlock =
          result.transcript && result.transcript.length > 0
            ? result.transcript
            : result.metadata.hasAudio
              ? '(transcrição vazia)'
              : '(vídeo sem faixa de áudio — analise os frames visualmente)';

        const segmentPreview =
          result.segments.length > 0
            ? `\n\nSegmentos:\n${result.segments
                .slice(0, 12)
                .map((segment) => `[${segment.start.toFixed(1)}s-${segment.end.toFixed(1)}s] ${segment.text}`)
                .join('\n')}`
            : '';

        const frameSummary =
          result.frames.length > 0
            ? `\n\nFrames extraídos (${result.frames.length}): ${result.frames.map((frame) => `${frame.fileName}@${frame.timestampSeconds}s`).join(', ')}`
            : '';

        return {
          type: 'content',
          value: [
            {
              type: 'text',
              text: `${metadataLines.join('\n')}\n\nTranscrição:\n${transcriptBlock}${segmentPreview}${frameSummary}`,
            },
            ...result.frames.map((frame) => ({
              type: 'file-data',
              data: frame.data,
              mediaType: frame.mimeType,
            })),
          ],
        };
      },
    };
  }
}
