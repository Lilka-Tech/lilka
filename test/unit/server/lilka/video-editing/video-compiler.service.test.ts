import { describe, expect, it } from 'bun:test';
import { TimelineMapperService } from '@/server/lilka/video-editing/domain/services/timeline-mapper.service';
import { VideoCompilerService } from '@/server/lilka/video-editing/domain/services/video-compiler.service';
import { buildTalkingHeadFixture } from '../../../../fixtures/video-editing.fixture';

describe('VideoCompilerService', () => {
  const compiler = new VideoCompilerService(new TimelineMapperService());

  it('compiles editorial artifacts into executable VideoIR', () => {
    const fixture = buildTalkingHeadFixture('/tmp/talking-head.mp4', 12);
    const videoIr = compiler.compile({
      materialAnalysis: fixture.materialAnalysis,
      editDecisions: fixture.editDecisions,
      visualPlan: fixture.visualPlan,
      audioPlan: fixture.audioPlan,
    });

    expect(videoIr.clips.length).toBeGreaterThan(0);
    expect(videoIr.composition.durationSeconds).toBeGreaterThan(0);
    expect(videoIr.sourceToTimeline.length).toBe(videoIr.clips.length);
    expect(videoIr.captions.length).toBeGreaterThan(0);
    expect(videoIr.overlays.length).toBe(1);
    expect(videoIr.audioOperations.length).toBe(2);
    if (videoIr.transforms.length > 0) {
      expect(videoIr.transforms.some((transform) => transform.type === 'scale')).toBe(true);
    }
  });

  it('maps caption and overlay times into timeline space', () => {
    const fixture = buildTalkingHeadFixture('/tmp/talking-head.mp4', 12);
    const videoIr = compiler.compile({
      materialAnalysis: fixture.materialAnalysis,
      editDecisions: fixture.editDecisions,
      visualPlan: fixture.visualPlan,
      audioPlan: fixture.audioPlan,
    });

    for (const caption of videoIr.captions) {
      expect(caption.end).toBeLessThanOrEqual(videoIr.composition.durationSeconds + 0.01);
    }

    for (const overlay of videoIr.overlays) {
      expect(overlay.end).toBeLessThanOrEqual(videoIr.composition.durationSeconds + 0.01);
    }
  });
});
