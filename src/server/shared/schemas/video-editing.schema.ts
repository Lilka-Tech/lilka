import { z } from 'zod';

export const VIDEO_EDITING_ARTIFACT_VERSION = 1 as const;

export const TimeRangeSchema = z.object({
  start: z.number().min(0),
  end: z.number().min(0),
});

export const SemanticAnchorSchema = z.object({
  semanticSegmentId: z.string().min(1),
  offset: z.number().min(0).default(0),
});

export const SourceAnchorSchema = z.object({
  sourceRange: TimeRangeSchema,
  transcriptRange: TimeRangeSchema.optional(),
  semanticSegmentId: z.string().min(1).optional(),
});

export const WordTokenSchema = z.object({
  text: z.string(),
  start: z.number().min(0),
  end: z.number().min(0),
});

export const TranscriptSegmentSchema = z.object({
  id: z.string().min(1),
  start: z.number().min(0),
  end: z.number().min(0),
  text: z.string(),
  words: z.array(WordTokenSchema).default([]),
});

export const SemanticSegmentSchema = z.object({
  id: z.string().min(1),
  start: z.number().min(0),
  end: z.number().min(0),
  label: z.string().min(1),
  summary: z.string().default(''),
  topic: z.string().optional(),
  strength: z.enum(['weak', 'neutral', 'strong']).default('neutral'),
});

export const MediaMetadataSchema = z.object({
  sourcePath: z.string().min(1),
  durationSeconds: z.number().min(0).nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  fps: z.number().positive().nullable().default(30),
  hasVideo: z.boolean(),
  hasAudio: z.boolean(),
});

export const MaterialAnalysisSchema = z.object({
  version: z.literal(VIDEO_EDITING_ARTIFACT_VERSION),
  source: MediaMetadataSchema,
  transcript: z.string(),
  words: z.array(WordTokenSchema).default([]),
  segments: z.array(TranscriptSegmentSchema).default([]),
  semanticSegments: z.array(SemanticSegmentSchema).min(1),
  topics: z.array(z.string()).default([]),
  mistakes: z.array(z.object({ anchor: SourceAnchorSchema, description: z.string() })).default([]),
  repetitions: z.array(z.object({ anchor: SourceAnchorSchema, description: z.string() })).default([]),
  pauses: z.array(z.object({ anchor: SourceAnchorSchema, keep: z.boolean(), description: z.string().optional() })).default([]),
  strongMoments: z.array(z.object({ anchor: SourceAnchorSchema, description: z.string() })).default([]),
  weakMoments: z.array(z.object({ anchor: SourceAnchorSchema, description: z.string() })).default([]),
  keyStatements: z.array(z.object({ anchor: SourceAnchorSchema, text: z.string() })).default([]),
  examples: z.array(z.object({ anchor: SourceAnchorSchema, description: z.string() })).default([]),
  visualObservations: z.array(z.string()).default([]),
  audioObservations: z.array(z.string()).default([]),
  opportunities: z.array(z.string()).default([]),
  goal: z.string().optional(),
});

export const EditSectionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  anchor: SourceAnchorSchema.optional(),
  notes: z.string().optional(),
});

export const SourceSelectionSchema = z.object({
  id: z.string().min(1),
  sourceRange: TimeRangeSchema,
  semanticSegmentId: z.string().optional(),
  reason: z.string().min(1),
});

export const EditRemovalSchema = z.object({
  id: z.string().min(1),
  sourceRange: TimeRangeSchema,
  semanticSegmentId: z.string().optional(),
  reason: z.string().min(1),
});

export const EditReorderSchema = z.object({
  id: z.string().min(1),
  selectionIds: z.array(z.string().min(1)).min(2),
  reason: z.string().min(1),
});

export const EmphasisDecisionSchema = z.object({
  id: z.string().min(1),
  anchor: SourceAnchorSchema,
  type: z.enum(['punch-in', 'hold-pause', 'jump-cut', 'caption-emphasis']),
  intensity: z.enum(['subtle', 'medium', 'strong']).default('medium'),
  notes: z.string().optional(),
});

export const EditDecisionsSchema = z.object({
  version: z.literal(VIDEO_EDITING_ARTIFACT_VERSION),
  hook: z.object({ anchor: SourceAnchorSchema, reason: z.string() }).optional(),
  sections: z.array(EditSectionSchema).default([]),
  sourceSelections: z.array(SourceSelectionSchema).min(1),
  removals: z.array(EditRemovalSchema).default([]),
  reorderings: z.array(EditReorderSchema).default([]),
  pacing: z.string().optional(),
  emphasis: z.array(EmphasisDecisionSchema).default([]),
  visualRequests: z.array(z.object({ anchor: SourceAnchorSchema, request: z.string() })).default([]),
  captionEmphasis: z.array(z.object({ anchor: SourceAnchorSchema, text: z.string() })).default([]),
  notes: z.array(z.string()).default([]),
});

export const VisualAssetSchema = z.object({
  id: z.string().min(1),
  path: z.string().min(1),
  kind: z.enum(['svg', 'image', 'remotion', 'text', 'lower-third']),
  mimeType: z.string().optional(),
});

export const VisualPlanItemSchema = z.object({
  id: z.string().min(1),
  asset: VisualAssetSchema,
  anchor: SemanticAnchorSchema,
  purpose: z.string().min(1),
  behavior: z.enum(['overlay', 'fullscreen', 'side-by-side', 'lower-third']).default('overlay'),
  importance: z.enum(['low', 'medium', 'high']).default('medium'),
  approximateDurationSeconds: z.number().positive().optional(),
  notes: z.string().optional(),
});

export const VisualPlanSchema = z.object({
  version: z.literal(VIDEO_EDITING_ARTIFACT_VERSION),
  items: z.array(VisualPlanItemSchema).default([]),
  styleNotes: z.array(z.string()).default([]),
});

export const AudioOperationSchema = z.object({
  id: z.string().min(1),
  type: z.enum([
    'dialogue-normalization',
    'noise-reduction',
    'eq',
    'compressor',
    'high-pass',
    'de-essing',
    'gain-correction',
    'crossfade',
    'fade-in',
    'fade-out',
  ]),
  preset: z.string().optional(),
  range: TimeRangeSchema.optional(),
  amount: z.enum(['light', 'medium', 'strong']).optional(),
  notes: z.string().optional(),
});

export const AudioPlanSchema = z.object({
  version: z.literal(VIDEO_EDITING_ARTIFACT_VERSION),
  operations: z.array(AudioOperationSchema).default([]),
  notes: z.array(z.string()).default([]),
});

export const TimelineRangeSchema = z.object({
  start: z.number().min(0),
  end: z.number().min(0),
});

export const VideoClipSchema = z.object({
  id: z.string().min(1),
  sourcePath: z.string().min(1),
  sourceRange: TimeRangeSchema,
  timelineRange: TimelineRangeSchema,
  speed: z.number().positive().default(1),
});

export const TransformSchema = z.object({
  id: z.string().min(1),
  clipId: z.string().min(1),
  type: z.enum(['scale', 'crop', 'position', 'opacity']),
  start: z.number().min(0),
  end: z.number().min(0),
  value: z.union([z.number(), z.object({ x: z.number(), y: z.number() }), z.object({ width: z.number(), height: z.number() })]),
});

export const CaptionCueSchema = z.object({
  id: z.string().min(1),
  start: z.number().min(0),
  end: z.number().min(0),
  text: z.string().min(1),
});

export const OverlaySchema = z.object({
  id: z.string().min(1),
  assetPath: z.string().min(1),
  start: z.number().min(0),
  end: z.number().min(0),
  behavior: z.enum(['overlay', 'fullscreen', 'side-by-side', 'lower-third']).default('overlay'),
  opacity: z.number().min(0).max(1).default(1),
});

export const AudioTrackOperationSchema = z.object({
  id: z.string().min(1),
  type: AudioOperationSchema.shape.type,
  preset: z.string().optional(),
  range: TimeRangeSchema.optional(),
  ffmpegFilter: z.string().optional(),
});

export const VideoIRSchema = z.object({
  version: z.literal(VIDEO_EDITING_ARTIFACT_VERSION),
  composition: z.object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    fps: z.number().positive(),
    durationSeconds: z.number().min(0),
  }),
  sourcePath: z.string().min(1),
  clips: z.array(VideoClipSchema).min(1),
  transforms: z.array(TransformSchema).default([]),
  captions: z.array(CaptionCueSchema).default([]),
  overlays: z.array(OverlaySchema).default([]),
  audioOperations: z.array(AudioTrackOperationSchema).default([]),
  sourceToTimeline: z.array(
    z.object({
      sourceStart: z.number().min(0),
      sourceEnd: z.number().min(0),
      timelineStart: z.number().min(0),
      timelineEnd: z.number().min(0),
    }),
  ),
});

export const ReviewIssueSchema = z.object({
  type: z.enum(['edit', 'visual', 'audio', 'build']),
  at: z.number().min(0).optional(),
  severity: z.enum(['low', 'medium', 'high']).default('medium'),
  description: z.string().min(1),
  suggestedAction: z.string().optional(),
});

export const ReviewResultSchema = z.object({
  version: z.literal(VIDEO_EDITING_ARTIFACT_VERSION),
  approved: z.boolean(),
  issues: z.array(ReviewIssueSchema).default([]),
  summary: z.string().optional(),
  iteration: z.number().int().positive().optional(),
});

export type TimeRange = z.infer<typeof TimeRangeSchema>;
export type SemanticAnchor = z.infer<typeof SemanticAnchorSchema>;
export type SourceAnchor = z.infer<typeof SourceAnchorSchema>;
export type MaterialAnalysis = z.infer<typeof MaterialAnalysisSchema>;
export type EditDecisions = z.infer<typeof EditDecisionsSchema>;
export type VisualPlan = z.infer<typeof VisualPlanSchema>;
export type AudioPlan = z.infer<typeof AudioPlanSchema>;
export type VideoIR = z.infer<typeof VideoIRSchema>;
export type ReviewResult = z.infer<typeof ReviewResultSchema>;
export type ReviewIssue = z.infer<typeof ReviewIssueSchema>;
