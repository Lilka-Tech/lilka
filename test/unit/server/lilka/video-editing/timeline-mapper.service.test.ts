import { describe, expect, it } from 'bun:test';
import { TimelineMapperService } from '@/server/lilka/video-editing/domain/services/timeline-mapper.service';
import { buildTalkingHeadFixture } from '../../../../fixtures/video-editing.fixture';

describe('TimelineMapperService', () => {
  const mapper = new TimelineMapperService();

  it('maps source time to timeline after removals', () => {
    const { editDecisions } = buildTalkingHeadFixture('/tmp/raw.mp4', 12);
    const timeline = mapper.buildFromEditDecisions(editDecisions);

    expect(timeline.segments.length).toBeGreaterThan(0);
    expect(timeline.durationSeconds).toBeLessThan(12);

    const mapped = mapper.sourceToTimeline(4, timeline.segments);
    expect(mapped).not.toBeNull();
    expect(mapped).toBeLessThan(timeline.durationSeconds);
  });

  it('subtracts removal ranges from selections', () => {
    const timeline = mapper.buildFromEditDecisions({
      version: 1,
      sections: [],
      sourceSelections: [{ id: 's1', sourceRange: { start: 0, end: 10 }, reason: 'keep' }],
      removals: [{ id: 'r1', sourceRange: { start: 2, end: 4 }, reason: 'cut' }],
      reorderings: [],
      emphasis: [],
      visualRequests: [],
      captionEmphasis: [],
      notes: [],
    });

    expect(timeline.keptRanges).toEqual([
      { start: 0, end: 2 },
      { start: 4, end: 10 },
    ]);
    expect(timeline.durationSeconds).toBe(8);
  });

  it('applies reorderings before building segments', () => {
    const timeline = mapper.buildFromEditDecisions({
      version: 1,
      sections: [],
      sourceSelections: [
        { id: 'a', sourceRange: { start: 0, end: 2 }, reason: 'a' },
        { id: 'b', sourceRange: { start: 5, end: 7 }, reason: 'b' },
      ],
      removals: [],
      reorderings: [{ id: 're', selectionIds: ['b', 'a'], reason: 'swap' }],
      emphasis: [],
      visualRequests: [],
      captionEmphasis: [],
      notes: [],
    });

    expect(timeline.segments[0].sourceStart).toBe(5);
    expect(timeline.segments[1].sourceStart).toBe(0);
  });

  it('resolves semantic anchors through source mapping', () => {
    const { materialAnalysis, editDecisions } = buildTalkingHeadFixture('/tmp/raw.mp4', 12);
    const timeline = mapper.buildFromEditDecisions(editDecisions);
    const anchor = mapper.resolveSemanticAnchor(
      { semanticSegmentId: 'semantic-body', offset: 0.5 },
      materialAnalysis,
      timeline.segments,
    );

    expect(anchor).not.toBeNull();
  });
});
