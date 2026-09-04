import { BadRequestException, Injectable } from '@nestjs/common';
import {
  AudioPlanSchema,
  EditDecisionsSchema,
  MaterialAnalysisSchema,
  type AudioPlan,
  type EditDecisions,
  type MaterialAnalysis,
  type VideoIR,
  VideoIRSchema,
  VisualPlanSchema,
  type VisualPlan,
} from '@/server/shared/schemas/video-editing.schema';
import { TimelineMapperService } from './timeline-mapper.service';

export type CompileVideoInput = {
  materialAnalysis: MaterialAnalysis;
  editDecisions: EditDecisions;
  visualPlan: VisualPlan;
  audioPlan: AudioPlan;
  renderProfile?: 'preview' | 'final';
};

@Injectable()
export class VideoCompilerService {
  constructor(private readonly timelineMapper: TimelineMapperService) {}

  compile(input: CompileVideoInput): VideoIR {
    const materialAnalysis = MaterialAnalysisSchema.parse(input.materialAnalysis);
    const editDecisions = EditDecisionsSchema.parse(input.editDecisions);
    const visualPlan = VisualPlanSchema.parse(input.visualPlan);
    const audioPlan = AudioPlanSchema.parse(input.audioPlan);

    const timeline = this.timelineMapper.buildFromEditDecisions(editDecisions);
    if (timeline.keptRanges.length === 0) {
      throw new BadRequestException('EditDecisions produced an empty timeline. At least one source selection must remain.');
    }

    const source = materialAnalysis.source;
    const width = source.width ?? 1280;
    const height = source.height ?? 720;
    const fps = source.fps ?? 30;

    const clips = timeline.segments.map((segment, index) => ({
      id: `clip-${index + 1}`,
      sourcePath: source.sourcePath,
      sourceRange: { start: segment.sourceStart, end: segment.sourceEnd },
      timelineRange: { start: segment.timelineStart, end: segment.timelineEnd },
      speed: 1,
    }));

    const transforms = editDecisions.emphasis
      .map((emphasis) => {
        const start = this.timelineMapper.resolveSourceAnchor(emphasis.anchor, timeline.segments);
        if (start === null) return null;
        const duration = Math.max(0.5, emphasis.anchor.sourceRange.end - emphasis.anchor.sourceRange.start);
        if (emphasis.type !== 'punch-in') return null;
        const scale = emphasis.intensity === 'strong' ? 1.2 : emphasis.intensity === 'medium' ? 1.12 : 1.06;
        return {
          id: emphasis.id,
          clipId: clips[0]?.id ?? 'clip-1',
          type: 'scale' as const,
          start,
          end: Math.min(timeline.durationSeconds, start + duration),
          value: scale,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const captions = materialAnalysis.segments
      .map((segment) => {
        const start = this.timelineMapper.sourceToTimeline(segment.start, timeline.segments);
        const end = this.timelineMapper.sourceToTimeline(segment.end, timeline.segments);
        if (start === null || end === null || end <= start) return null;
        return {
          id: segment.id,
          start,
          end,
          text: segment.text.trim(),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null && item.text.length > 0);

    const overlays = visualPlan.items
      .map((item) => {
        const start = this.timelineMapper.resolveSemanticAnchor(item.anchor, materialAnalysis, timeline.segments);
        if (start === null) return null;
        const duration = item.approximateDurationSeconds ?? 4;
        return {
          id: item.id,
          assetPath: item.asset.path,
          start,
          end: Math.min(timeline.durationSeconds, start + duration),
          behavior: item.behavior,
          opacity: 1,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const audioOperations = audioPlan.operations.map((operation) => ({
      id: operation.id,
      type: operation.type,
      preset: operation.preset,
      range: operation.range,
      ffmpegFilter: this.mapAudioOperationToFilter(operation),
    }));

    const videoIr: VideoIR = {
      version: 1,
      composition: {
        width,
        height,
        fps,
        durationSeconds: timeline.durationSeconds,
      },
      sourcePath: source.sourcePath,
      clips,
      transforms,
      captions,
      overlays,
      audioOperations,
      sourceToTimeline: timeline.segments.map((segment) => ({
        sourceStart: segment.sourceStart,
        sourceEnd: segment.sourceEnd,
        timelineStart: segment.timelineStart,
        timelineEnd: segment.timelineEnd,
      })),
    };

    return VideoIRSchema.parse(videoIr);
  }

  private mapAudioOperationToFilter(operation: AudioPlan['operations'][number]): string | undefined {
    switch (operation.type) {
      case 'dialogue-normalization':
        return 'loudnorm=I=-16:TP=-1.5:LRA=11';
      case 'noise-reduction':
        return operation.amount === 'strong' ? 'afftdn=nf=-20' : operation.amount === 'light' ? 'afftdn=nf=-10' : 'afftdn=nf=-15';
      case 'high-pass':
        return 'highpass=f=80';
      case 'compressor':
        return 'acompressor=threshold=-18dB:ratio=3:attack=5:release=50';
      case 'fade-in':
        return 'afade=t=in:st=0:d=0.3';
      case 'fade-out':
        return `afade=t=out:st=0:d=0.3`;
      default:
        return undefined;
    }
  }
}
