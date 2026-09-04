import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import { BadRequestException } from '@nestjs/common';
import {
  AudioPlanSchema,
  EditDecisionsSchema,
  MaterialAnalysisSchema,
  ReviewResultSchema,
  VideoIRSchema,
  VisualPlanSchema,
} from '@/server/shared/schemas/video-editing.schema';
import { VideoCompilerService } from '@/server/lilka/video-editing/domain/services/video-compiler.service';
import { VideoRendererService } from '@/server/lilka/video-editing/domain/services/video-renderer.service';
import { ReviewRouterService } from '@/server/lilka/video-editing/domain/services/review-router.service';
import { SilenceDetectionService } from '@/server/lilka/video-editing/domain/services/silence-detection.service';
import { TranscriptionService } from '@/server/lilka/tools/domain/services/transcription.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';

@Injectable()
export class VideoEditingToolsProvider {
  constructor(
    private readonly transcriptionService: TranscriptionService,
    private readonly compiler: VideoCompilerService,
    private readonly renderer: VideoRendererService,
    private readonly reviewRouter: ReviewRouterService,
    private readonly silenceDetection: SilenceDetectionService,
  ) {}

  build(): Record<string, ToolDefinition> {
    return {
      probe_media: this.probeMedia(),
      detect_silence: this.detectSilence(),
      validate_video_artifacts: this.validateArtifacts(),
      compile_video_ir: this.compileVideoIr(),
      render_video: this.renderVideo(),
      route_review_result: this.routeReviewResult(),
    };
  }

  private detectSilence(): ToolDefinition {
    return {
      name: 'detect_silence',
      description:
        'Detect silent ranges in a media file using FFmpeg silencedetect. Returns timestamp ranges useful for editorial cut decisions.',
      group: 'video',
      parametersSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Absolute or workspace-relative media path.' },
          noiseDb: { type: 'number', description: 'Silence threshold in dB. Default: -30.' },
          minDurationSeconds: { type: 'number', description: 'Minimum silence duration in seconds. Default: 0.35.' },
        },
        required: ['path'],
      },
      execute: async (args: { path: string; noiseDb?: number; minDurationSeconds?: number }) => {
        return this.silenceDetection.detect(args);
      },
    };
  }

  private probeMedia(): ToolDefinition {
    return {
      name: 'probe_media',
      description:
        'Probe a local media file and return technical metadata (duration, resolution, codecs, audio/video presence). Use before editing to understand source constraints.',
      group: 'video',
      parametersSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Absolute or workspace-relative media path.' },
        },
        required: ['path'],
      },
      execute: async (args: { path: string }) => {
        const result = await this.transcriptionService.transcribeVideo({
          path: args.path,
          mode: 'audio_only',
        });
        return {
          metadata: result.metadata,
          language: result.language,
          transcriptPreview: result.transcript?.slice(0, 500) ?? null,
          segmentCount: result.segments.length,
        };
      },
    };
  }

  private validateArtifacts(): ToolDefinition {
    return {
      name: 'validate_video_artifacts',
      description:
        'Validate structured video editing artifacts (MaterialAnalysis, EditDecisions, VisualPlan, AudioPlan, VideoIR, ReviewResult) against the Lilka schema.',
      group: 'video',
      parametersSchema: {
        type: 'object',
        properties: {
          artifactType: {
            type: 'string',
            enum: ['material-analysis', 'edit-decisions', 'visual-plan', 'audio-plan', 'video-ir', 'review-result'],
          },
          artifact: { type: 'object', description: 'Artifact JSON payload.' },
        },
        required: ['artifactType', 'artifact'],
      },
      execute: async (args: { artifactType: string; artifact: unknown }) => {
        switch (args.artifactType) {
          case 'material-analysis':
            return { valid: true, parsed: MaterialAnalysisSchema.parse(args.artifact) };
          case 'edit-decisions':
            return { valid: true, parsed: EditDecisionsSchema.parse(args.artifact) };
          case 'visual-plan':
            return { valid: true, parsed: VisualPlanSchema.parse(args.artifact) };
          case 'audio-plan':
            return { valid: true, parsed: AudioPlanSchema.parse(args.artifact) };
          case 'video-ir':
            return { valid: true, parsed: VideoIRSchema.parse(args.artifact) };
          case 'review-result':
            return { valid: true, parsed: ReviewResultSchema.parse(args.artifact) };
          default:
            throw new BadRequestException(`Unsupported artifact type: ${args.artifactType}`);
        }
      },
    };
  }

  private compileVideoIr(): ToolDefinition {
    return {
      name: 'compile_video_ir',
      description:
        'Compile editorial artifacts into a deterministic VideoIR timeline. Transforms semantic edit/visual/audio decisions into executable clip, caption, overlay and audio instructions.',
      group: 'video',
      parametersSchema: {
        type: 'object',
        properties: {
          materialAnalysis: { type: 'object' },
          editDecisions: { type: 'object' },
          visualPlan: { type: 'object' },
          audioPlan: { type: 'object' },
        },
        required: ['materialAnalysis', 'editDecisions', 'visualPlan', 'audioPlan'],
      },
      execute: async (args: {
        materialAnalysis: unknown;
        editDecisions: unknown;
        visualPlan: unknown;
        audioPlan: unknown;
      }) => {
        return this.compiler.compile({
          materialAnalysis: MaterialAnalysisSchema.parse(args.materialAnalysis),
          editDecisions: EditDecisionsSchema.parse(args.editDecisions),
          visualPlan: VisualPlanSchema.parse(args.visualPlan),
          audioPlan: AudioPlanSchema.parse(args.audioPlan),
        });
      },
    };
  }

  private renderVideo(): ToolDefinition {
    return {
      name: 'render_video',
      description:
        'Render a VideoIR to MP4 using FFmpeg. Use profile preview for review iterations and final for delivery.',
      group: 'video',
      parametersSchema: {
        type: 'object',
        properties: {
          videoIr: { type: 'object' },
          outputPath: { type: 'string' },
          profile: { type: 'string', enum: ['preview', 'final'] },
        },
        required: ['videoIr', 'outputPath'],
      },
      execute: async (args: { videoIr: unknown; outputPath: string; profile?: 'preview' | 'final' }) => {
        return this.renderer.render(VideoIRSchema.parse(args.videoIr), {
          outputPath: args.outputPath,
          profile: args.profile,
        });
      },
    };
  }

  private routeReviewResult(): ToolDefinition {
    return {
      name: 'route_review_result',
      description:
        'Evaluate a ReviewResult and return routing targets for the improvement loop (edit, visuals, audio, build) with iteration limits.',
      group: 'video',
      parametersSchema: {
        type: 'object',
        properties: {
          reviewResult: { type: 'object' },
          maxIterations: { type: 'number' },
        },
        required: ['reviewResult'],
      },
      execute: async (args: { reviewResult: unknown; maxIterations?: number }) => {
        return this.reviewRouter.route(ReviewResultSchema.parse(args.reviewResult), args.maxIterations ?? 3);
      },
    };
  }
}
