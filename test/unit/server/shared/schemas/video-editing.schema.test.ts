import { describe, expect, it } from 'bun:test';
import {
  AudioPlanSchema,
  EditDecisionsSchema,
  MaterialAnalysisSchema,
  ReviewResultSchema,
  VideoIRSchema,
  VisualPlanSchema,
} from '@/server/shared/schemas/video-editing.schema';
import { buildTalkingHeadFixture } from '../../../../fixtures/video-editing.fixture';

describe('video-editing.schema', () => {
  it('validates a complete talking-head fixture', () => {
    const { materialAnalysis, editDecisions, visualPlan, audioPlan } = buildTalkingHeadFixture('/tmp/raw.mp4', 12);

    expect(MaterialAnalysisSchema.parse(materialAnalysis).semanticSegments.length).toBeGreaterThan(0);
    expect(EditDecisionsSchema.parse(editDecisions).sourceSelections.length).toBeGreaterThan(0);
    expect(VisualPlanSchema.parse(visualPlan).items.length).toBeGreaterThan(0);
    expect(AudioPlanSchema.parse(audioPlan).operations.length).toBeGreaterThan(0);
  });

  it('rejects VideoIR without clips', () => {
    expect(() =>
      VideoIRSchema.parse({
        version: 1,
        composition: { width: 1280, height: 720, fps: 30, durationSeconds: 10 },
        sourcePath: '/tmp/raw.mp4',
        clips: [],
        transforms: [],
        captions: [],
        overlays: [],
        audioOperations: [],
        sourceToTimeline: [],
      }),
    ).toThrow();
  });

  it('parses approved and rejected review results', () => {
    expect(ReviewResultSchema.parse({ version: 1, approved: true }).approved).toBe(true);
    expect(
      ReviewResultSchema.parse({
        version: 1,
        approved: false,
        issues: [{ type: 'edit', description: 'Abrupt cut', severity: 'medium' }],
      }).issues.length,
    ).toBe(1);
  });
});
