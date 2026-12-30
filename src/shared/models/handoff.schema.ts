import { z } from 'zod';

export const HandoffVoiceInputModeSchema = z.enum(['ptt', 'toggle', 'vad']);
export type HandoffVoiceInputMode = z.infer<typeof HandoffVoiceInputModeSchema>;

export const HandoffOutputModeSchema = z.enum(['text', 'silent', 'voice']);
export type HandoffOutputMode = z.infer<typeof HandoffOutputModeSchema>;

export const HandoffConfirmationPolicySchema = z.enum(['strict', 'balanced', 'fast']);
export type HandoffConfirmationPolicy = z.infer<typeof HandoffConfirmationPolicySchema>;

/**
 * Each cognitive slot in Handoff can inherit the global Settings default (`'default'`),
 * be explicitly turned off (`'disabled'`), or pin a specific catalog model ID / reference.
 */
export const HandoffSlotBindingSchema = z.string().trim().min(1).max(200).default('default');
export type HandoffSlotBinding = z.infer<typeof HandoffSlotBindingSchema>;

const HandoffSlotValueSchema = z.string().trim().min(1).max(200);

export const HandoffSlotsConfigSchema = z.object({
  llm: HandoffSlotBindingSchema.default('default'),
  image: HandoffSlotBindingSchema.default('default'),
  decisions: HandoffSlotBindingSchema.default('default'),
  voiceStt: HandoffSlotBindingSchema.default('default'),
  voiceTts: HandoffSlotBindingSchema.default('default'),
  live: HandoffSlotBindingSchema.default('default'),
});
export type HandoffSlotsConfig = z.infer<typeof HandoffSlotsConfigSchema>;

export const HandoffSlotsPatchSchema = z.object({
  llm: HandoffSlotValueSchema.optional(),
  image: HandoffSlotValueSchema.optional(),
  decisions: HandoffSlotValueSchema.optional(),
  voiceStt: HandoffSlotValueSchema.optional(),
  voiceTts: HandoffSlotValueSchema.optional(),
  live: HandoffSlotValueSchema.optional(),
});

export const HotkeyTriggerModeSchema = z.enum(['tap', 'double_tap', 'hold']);
export type HotkeyTriggerMode = z.infer<typeof HotkeyTriggerModeSchema>;

export const HandoffHotkeyBindingSchema = z.object({
  keyCode: z.number().int().min(0).max(255),
  command: z.boolean().default(false),
  option: z.boolean().default(false),
  control: z.boolean().default(false),
  shift: z.boolean().default(false),
  fn: z.boolean().default(false),
  trigger: HotkeyTriggerModeSchema.default('tap'),
  displayLabel: z.string().trim().min(1).max(60).optional(),
});
export type HandoffHotkeyBinding = z.infer<typeof HandoffHotkeyBindingSchema>;

export const DEFAULT_HANDOFF_PROTECTED_BUNDLES = [
  'com.1password.1password',
  'com.agilebits.onepassword7',
  'com.apple.keychainaccess',
  'com.bitwarden.desktop',
] as const;

export const HandoffConfigSchema = z.object({
  enabled: z.boolean().default(true),
  hotkey: HandoffHotkeyBindingSchema.nullable().default({
    keyCode: 0x31,
    command: false,
    option: false,
    control: true,
    shift: false,
    fn: false,
    trigger: 'tap',
    displayLabel: '⌃ Space',
  }),
  voiceHotkey: HandoffHotkeyBindingSchema.nullable().default(null),
  voiceInputMode: HandoffVoiceInputModeSchema.default('vad'),
  outputMode: HandoffOutputModeSchema.default('text'),
  confirmationPolicy: HandoffConfirmationPolicySchema.default('strict'),
  protectedBundleIds: z
    .array(z.string().trim().min(1).max(200))
    .max(100)
    .default([...DEFAULT_HANDOFF_PROTECTED_BUNDLES]),
  mcpServerId: z.uuid().nullable().default(null),
  mcpCommandOverride: z.string().trim().min(1).max(300).nullable().default(null),
  slots: HandoffSlotsConfigSchema.default({
    llm: 'default',
    image: 'default',
    decisions: 'default',
    voiceStt: 'default',
    voiceTts: 'default',
    live: 'default',
  }),
  maxBatchActions: z.number().int().min(1).max(6).default(4),
  maxStepsPerTurn: z.number().int().min(1).max(30).default(12),
  vadSilenceMs: z.number().int().min(200).max(3000).default(700),
  sessionRetentionDays: z.number().int().min(1).max(90).default(14),
});
export type HandoffConfig = z.infer<typeof HandoffConfigSchema>;

export const HandoffConfigPatchSchema = z.object({
  enabled: z.boolean().optional(),
  hotkey: HandoffHotkeyBindingSchema.nullable().optional(),
  voiceHotkey: HandoffHotkeyBindingSchema.nullable().optional(),
  voiceInputMode: HandoffVoiceInputModeSchema.optional(),
  outputMode: HandoffOutputModeSchema.optional(),
  confirmationPolicy: HandoffConfirmationPolicySchema.optional(),
  protectedBundleIds: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
  mcpServerId: z.uuid().nullable().optional(),
  mcpCommandOverride: z.string().trim().min(1).max(300).nullable().optional(),
  slots: HandoffSlotsPatchSchema.optional(),
  maxBatchActions: z.number().int().min(1).max(6).optional(),
  maxStepsPerTurn: z.number().int().min(1).max(30).optional(),
  vadSilenceMs: z.number().int().min(200).max(3000).optional(),
  sessionRetentionDays: z.number().int().min(1).max(90).optional(),
});
export type HandoffConfigPatch = z.infer<typeof HandoffConfigPatchSchema>;

export const DEFAULT_HANDOFF_CONFIG: HandoffConfig = HandoffConfigSchema.parse({});

export function normalizeHandoffConfig(input: unknown): HandoffConfig {
  const parsed = HandoffConfigSchema.safeParse(input ?? {});
  return parsed.success ? parsed.data : DEFAULT_HANDOFF_CONFIG;
}

export const HandoffPieceIdSchema = z.enum(['llm', 'image', 'decisions', 'voiceStt', 'voiceTts', 'live']);
export type HandoffPieceId = z.infer<typeof HandoffPieceIdSchema>;

export const HandoffTopologyIdSchema = z.enum([
  'unconfigured',
  'decisions_only',
  'llm_only',
  'image_only',
  'live_only',
  'decisions_llm',
  'decisions_image',
  'image_llm',
  'decisions_image_llm',
  'live_decisions',
  'live_image',
  'live_llm',
  'full_adaptive',
]);
export type HandoffTopologyId = z.infer<typeof HandoffTopologyIdSchema>;

export const HandoffLiveProtocolSchema = z.enum(['gemini_live_ws', 'openai_realtime_ws', 'omni_ws', 'omni_http']);
export type HandoffLiveProtocol = z.infer<typeof HandoffLiveProtocolSchema>;

export const HandoffPiecePreflightStatusSchema = z.object({
  piece: HandoffPieceIdSchema,
  available: z.boolean(),
  modelLabel: z.string().nullable().default(null),
  latencyMs: z.number().int().nonnegative().default(0),
  reason: z.string().nullable().default(null),
});
export type HandoffPiecePreflightStatus = z.infer<typeof HandoffPiecePreflightStatusSchema>;

export const HandoffTopologySummarySchema = z.object({
  topologyId: HandoffTopologyIdSchema,
  ready: z.boolean(),
  label: z.string(),
  description: z.string(),
  activePieces: z.array(HandoffPieceIdSchema),
  primaryRole: z.enum(['none', 'decisions', 'llm', 'image', 'live']),
  supportsFreeTextGeneration: z.boolean(),
  supportsVisualGrounding: z.boolean(),
  supportsLiveStreaming: z.boolean(),
  supportsVoiceInput: z.boolean(),
  supportsVoiceOutput: z.boolean(),
  liveProtocol: HandoffLiveProtocolSchema.nullable().optional(),
  warnings: z.array(z.string()).default([]),
  preflight: z.array(HandoffPiecePreflightStatusSchema).optional(),
});
export type HandoffTopologySummary = z.infer<typeof HandoffTopologySummarySchema>;

export const HandoffSessionStatusSchema = z.enum(['idle', 'ready', 'listening', 'thinking', 'acting', 'confirming', 'paused', 'completed', 'error']);
export type HandoffSessionStatus = z.infer<typeof HandoffSessionStatusSchema>;

export const HandoffActionKindSchema = z.enum([
  'list_apps',
  'list_windows',
  'query',
  'get_app_state',
  'click',
  'secondary_click',
  'scroll',
  'drag',
  'type_text',
  'press_key',
  'set_value',
  'select_text',
  'guide_highlight',
  'work_browser_action',
  'wait_settle',
  'ask_user',
  'done',
]);
export type HandoffActionKind = z.infer<typeof HandoffActionKindSchema>;

export const HandoffTargetBoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
  normalized: z.boolean().default(false),
});
export type HandoffTargetBox = z.infer<typeof HandoffTargetBoxSchema>;

export const HandoffActionSchema = z.object({
  id: z.string().min(1).max(80).optional(),
  kind: HandoffActionKindSchema,
  app: z.string().max(200).optional(),
  windowId: z.union([z.string(), z.number()]).optional(),
  elementId: z.string().max(200).optional(),
  queryText: z.string().max(400).optional(),
  queryRole: z.string().max(120).optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  endX: z.number().optional(),
  endY: z.number().optional(),
  deltaX: z.number().optional(),
  deltaY: z.number().optional(),
  text: z.string().max(8000).optional(),
  key: z.string().max(80).optional(),
  modifiers: z.array(z.string().max(32)).max(6).optional(),
  cursorMode: z.enum(['select', 'before', 'after']).optional(),
  includeScreenshot: z.boolean().optional(),
  box: HandoffTargetBoxSchema.optional(),
  label: z.string().max(240).optional(),
  message: z.string().max(2000).optional(),
  waitMs: z.number().int().min(0).max(5000).optional(),
});
export type HandoffAction = z.infer<typeof HandoffActionSchema>;

export const HandoffRiskLevelSchema = z.enum(['safe', 'confirm_user', 'block']);
export type HandoffRiskLevel = z.infer<typeof HandoffRiskLevelSchema>;

export const HandoffSafetyAssessmentSchema = z.object({
  level: HandoffRiskLevelSchema,
  reason: z.string(),
  source: z.enum(['deterministic', 'decisions_s1', 'combined']),
  possibleInjection: z.boolean().default(false),
  injectionProbability: z.number().min(0).max(1).optional(),
});
export type HandoffSafetyAssessment = z.infer<typeof HandoffSafetyAssessmentSchema>;

export const HandoffOverlayTelemetrySchema = z.object({
  kind: z.enum(['clear', 'cursor', 'highlight', 'ripple', 'drag_preview', 'guide_callout']),
  x: z.number().optional(),
  y: z.number().optional(),
  endX: z.number().optional(),
  endY: z.number().optional(),
  box: HandoffTargetBoxSchema.optional(),
  label: z.string().max(200).optional(),
  tone: z.enum(['action', 'guide', 'confirm', 'paused']).default('action'),
  ttlMs: z.number().int().min(100).max(30_000).optional(),
});
export type HandoffOverlayTelemetry = z.infer<typeof HandoffOverlayTelemetrySchema>;

export const HandoffPlaybookStepSchema = z.object({
  kind: HandoffActionKindSchema,
  key: z.string().max(80).optional(),
  modifiers: z.array(z.string().max(32)).max(6).optional(),
  queryText: z.string().max(200).optional(),
  queryRole: z.string().max(80).optional(),
  textTemplate: z.string().max(400).optional(),
  note: z.string().max(240).optional(),
});
export type HandoffPlaybookStep = z.infer<typeof HandoffPlaybookStepSchema>;

export const HandoffPlaybookInputSchema = z.object({
  id: z.uuid().optional(),
  bundleId: z.string().trim().min(1).max(200),
  appName: z.string().trim().min(1).max(160),
  intentTitle: z.string().trim().min(1).max(200),
  keywords: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  steps: z.array(HandoffPlaybookStepSchema).min(1).max(12),
});
export type HandoffPlaybookInput = z.infer<typeof HandoffPlaybookInputSchema>;

export const HandoffClientWsMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('session.start'),
    outputMode: HandoffOutputModeSchema.optional(),
    activeApp: z.object({ bundleId: z.string(), appName: z.string(), pid: z.number() }).nullable().optional(),
  }),
  z.object({ type: z.literal('session.stop') }),
  z.object({
    type: z.literal('session.pause'),
    reason: z.string().max(200).optional(),
  }),
  z.object({ type: z.literal('session.resume') }),
  z.object({
    type: z.literal('session.set_output_mode'),
    outputMode: HandoffOutputModeSchema,
  }),
  z.object({
    type: z.literal('input.text'),
    text: z.string().min(1).max(8000),
    activeApp: z.object({ bundleId: z.string(), appName: z.string(), pid: z.number() }).nullable().optional(),
    frameJpegBase64: z.string().optional(),
    frameWidth: z.number().int().positive().optional(),
    frameHeight: z.number().int().positive().optional(),
    ocrBlocks: z
      .array(
        z.object({
          text: z.string(),
          x: z.number(),
          y: z.number(),
          width: z.number(),
          height: z.number(),
        }),
      )
      .optional(),
    inkMarks: z
      .array(
        z.object({
          shape: z.string(),
          boxNorm: z.tuple([z.number(), z.number(), z.number(), z.number()]),
          label: z.string().nullable().optional(),
        }),
      )
      .optional(),
  }),
  z.object({
    type: z.literal('input.audio_file'),
    audioPath: z.string().min(1),
    durationMs: z.number().nonnegative().optional(),
    activeApp: z.object({ bundleId: z.string(), appName: z.string(), pid: z.number() }).nullable().optional(),
    frameJpegBase64: z.string().optional(),
    frameWidth: z.number().int().positive().optional(),
    frameHeight: z.number().int().positive().optional(),
  }),
  z.object({
    type: z.literal('input.audio_chunk'),
    pcm16Base64: z.string().min(1),
    sampleRate: z.number().int().default(16_000),
    speechEnd: z.boolean().default(false),
  }),
  z.object({
    type: z.literal('screen.scene_changed'),
    frameSeq: z.number().int().nonnegative(),
    sceneDiff: z.number().min(0).max(1),
    settledMs: z.number().nonnegative(),
    frameJpegBase64: z.string().optional(),
    frameWidth: z.number().int().positive().optional(),
    frameHeight: z.number().int().positive().optional(),
    activeApp: z.object({ bundleId: z.string(), appName: z.string(), pid: z.number() }).nullable().optional(),
  }),
  z.object({
    type: z.literal('human.interrupt'),
    source: z.enum(['mouse', 'escape', 'hotkey', 'barge_in', 'ui_stop']),
    timestampMs: z.number().optional(),
  }),
  z.object({
    type: z.literal('confirm.decision'),
    confirmationId: z.string().min(1),
    approved: z.boolean(),
  }),
]);
export type HandoffClientWsMessage = z.infer<typeof HandoffClientWsMessageSchema>;
