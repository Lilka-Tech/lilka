import type {
  AudioPlan,
  EditDecisions,
  MaterialAnalysis,
  VisualPlan,
} from '@/server/shared/schemas/video-editing.schema';

export function buildTalkingHeadFixture(sourcePath: string, durationSeconds = 12): {
  materialAnalysis: MaterialAnalysis;
  editDecisions: EditDecisions;
  visualPlan: VisualPlan;
  audioPlan: AudioPlan;
} {
  const materialAnalysis: MaterialAnalysis = {
    version: 1,
    source: {
      sourcePath,
      durationSeconds,
      width: 1280,
      height: 720,
      fps: 30,
      hasVideo: true,
      hasAudio: true,
    },
    transcript: 'Hello world. This is a test clip for automated editing.',
    words: [],
    segments: [
      {
        id: 'seg-1',
        start: 0,
        end: 3,
        text: 'Hello world.',
        words: [],
      },
      {
        id: 'seg-2',
        start: 3,
        end: 8,
        text: 'This is a test clip',
        words: [],
      },
      {
        id: 'seg-3',
        start: 8,
        end: durationSeconds,
        text: 'for automated editing.',
        words: [],
      },
    ],
    semanticSegments: [
      {
        id: 'semantic-hook',
        start: 0,
        end: 3,
        label: 'hook',
        summary: 'Opening greeting',
        strength: 'strong',
      },
      {
        id: 'semantic-body',
        start: 3,
        end: 8,
        label: 'explanation',
        summary: 'Main explanation',
        strength: 'neutral',
      },
      {
        id: 'semantic-close',
        start: 8,
        end: durationSeconds,
        label: 'close',
        summary: 'Closing line',
        strength: 'neutral',
      },
    ],
    topics: ['demo'],
    mistakes: [],
    repetitions: [],
    pauses: [],
    strongMoments: [],
    weakMoments: [],
    keyStatements: [],
    examples: [],
    visualObservations: [],
    audioObservations: [],
    opportunities: ['illustrate concept with simple diagram'],
    goal: 'Clean talking-head edit with captions and one visual',
  };

  const editDecisions: EditDecisions = {
    version: 1,
    hook: {
      anchor: { sourceRange: { start: 0, end: 3 }, semanticSegmentId: 'semantic-hook' },
      reason: 'Strong opening',
    },
    sections: [],
    sourceSelections: [
      {
        id: 'sel-1',
        sourceRange: { start: 0, end: durationSeconds },
        semanticSegmentId: 'semantic-body',
        reason: 'Keep full narrative after removing false start',
      },
    ],
    removals: [
      {
        id: 'rem-1',
        sourceRange: { start: 2.5, end: 3.2 },
        reason: 'Remove awkward pause after greeting',
      },
    ],
    reorderings: [],
    pacing: 'snappy',
    emphasis: [
      {
        id: 'emph-1',
        anchor: { sourceRange: { start: 3, end: 5 }, semanticSegmentId: 'semantic-body' },
        type: 'punch-in',
        intensity: 'medium',
      },
    ],
    visualRequests: [],
    captionEmphasis: [],
    notes: [],
  };

  const visualPlan: VisualPlan = {
    version: 1,
    items: [
      {
        id: 'vis-1',
        asset: {
          id: 'asset-diagram',
          path: sourcePath.replace(/\.[^.]+$/, '-diagram.svg'),
          kind: 'svg',
          mimeType: 'image/svg+xml',
        },
        anchor: { semanticSegmentId: 'semantic-body', offset: 0.5 },
        purpose: 'Illustrate the demo concept',
        behavior: 'overlay',
        importance: 'medium',
        approximateDurationSeconds: 3,
      },
    ],
    styleNotes: ['minimal line art'],
  };

  const audioPlan: AudioPlan = {
    version: 1,
    operations: [
      {
        id: 'audio-1',
        type: 'dialogue-normalization',
        preset: 'youtube-dialogue',
      },
      {
        id: 'audio-2',
        type: 'high-pass',
      },
    ],
    notes: [],
  };

  return { materialAnalysis, editDecisions, visualPlan, audioPlan };
}
