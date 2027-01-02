import { z } from 'zod';
import {
  DEFAULT_HANDOFF_CONFIG,
  HandoffConfigPatchSchema,
  HandoffConfigSchema,
  HandoffHotkeyBindingSchema,
  type HotkeyTriggerMode,
  HotkeyTriggerModeSchema,
} from './handoff.schema';

export { type HotkeyTriggerMode, HotkeyTriggerModeSchema };

export const HotkeyBindingSchema = HandoffHotkeyBindingSchema;

export type HotkeyBinding = z.infer<typeof HotkeyBindingSchema>;

export const VocabularyEntrySchema = z.object({
  term: z.string().trim().min(1).max(120),
  soundsLike: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
});

export type VocabularyEntry = z.infer<typeof VocabularyEntrySchema>;

export const TextReplacementSchema = z.object({
  from: z.string().min(1).max(120),
  to: z.string().max(400),
  caseSensitive: z.boolean().default(false),
});

export type TextReplacement = z.infer<typeof TextReplacementSchema>;

export const CleanupModeSchema = z.enum(['auto', 'apple_intelligence', 'catalog_model', 'off']);
export type CleanupMode = z.infer<typeof CleanupModeSchema>;

export const DictationModeSchema = z.enum(['hold', 'toggle']);
export type DictationMode = z.infer<typeof DictationModeSchema>;

export const MeetingPolicySchema = z.enum(['auto', 'ask', 'never']);
export type MeetingPolicy = z.infer<typeof MeetingPolicySchema>;

export const MeetingDetectionModeSchema = z.enum(['auto', 'ask']);
export type MeetingDetectionMode = z.infer<typeof MeetingDetectionModeSchema>;

export const AmbientCaptureConfigSchema = z.object({
  enabled: z.boolean().default(true),
  dictationHotkey: HotkeyBindingSchema.nullable().default({
    keyCode: 0x31,
    command: false,
    option: true,
    control: false,
    shift: false,
    fn: false,
    trigger: 'hold',
    displayLabel: '⌥ Space',
  }),
  dictationMode: DictationModeSchema.default('hold'),
  rawDictationHotkey: HotkeyBindingSchema.nullable().default(null),
  annotateHotkey: HotkeyBindingSchema.nullable().default({
    keyCode: 0x00,
    command: false,
    option: true,
    control: false,
    shift: true,
    fn: false,
    trigger: 'tap',
    displayLabel: '⌥⇧ A',
  }),
  meetingToggleHotkey: HotkeyBindingSchema.nullable().default({
    keyCode: 0x2e,
    command: false,
    option: true,
    control: false,
    shift: true,
    fn: false,
    trigger: 'tap',
    displayLabel: '⌥⇧ M',
  }),
  pasteLastHotkey: HotkeyBindingSchema.nullable().default({
    keyCode: 0x09,
    command: false,
    option: true,
    control: false,
    shift: true,
    fn: false,
    trigger: 'tap',
    displayLabel: '⌥⇧ V',
  }),
  preferredMicDevice: z.string().trim().min(1).max(200).nullable().default(null),
  preserveClipboard: z.boolean().default(true),
  cleanupMode: CleanupModeSchema.default('auto'),
  cleanupSkipUnderWords: z.number().int().min(0).max(50).default(0),
  removeFillerWords: z.boolean().default(true),
  vocabulary: z.array(VocabularyEntrySchema).max(500).default([]),
  replacements: z.array(TextReplacementSchema).max(500).default([]),
  dictationRetentionDays: z.number().int().min(1).max(90).default(7),
  autoRunImageInput: z.boolean().default(true),
  autoRunVideoInput: z.boolean().default(true),
  copyPromptAfterAnnotate: z.boolean().default(true),
  clipboardPromptTemplate: z.string().max(4000).nullable().default(null),
  captureVideoRetentionDays: z.number().int().min(1).max(365).default(30),
  meetingDetectionEnabled: z.boolean().default(true),
  meetingDetectionMode: MeetingDetectionModeSchema.default('auto'),
  meetingAppPolicies: z.record(z.string(), MeetingPolicySchema).default({}),
  defaultMeetingProjectId: z.uuid().nullable().default(null),
  lastMeetingProjectId: z.uuid().nullable().default(null),
  handoff: HandoffConfigSchema.default(DEFAULT_HANDOFF_CONFIG),
});

export type AmbientCaptureConfig = z.infer<typeof AmbientCaptureConfigSchema>;

export const AmbientCaptureConfigPatchSchema = z.object({
  enabled: z.boolean().optional(),
  dictationHotkey: HotkeyBindingSchema.nullable().optional(),
  dictationMode: DictationModeSchema.optional(),
  rawDictationHotkey: HotkeyBindingSchema.nullable().optional(),
  annotateHotkey: HotkeyBindingSchema.nullable().optional(),
  meetingToggleHotkey: HotkeyBindingSchema.nullable().optional(),
  pasteLastHotkey: HotkeyBindingSchema.nullable().optional(),
  preferredMicDevice: z.string().trim().min(1).max(200).nullable().optional(),
  preserveClipboard: z.boolean().optional(),
  cleanupMode: CleanupModeSchema.optional(),
  cleanupSkipUnderWords: z.number().int().min(0).max(50).optional(),
  removeFillerWords: z.boolean().optional(),
  vocabulary: z.array(VocabularyEntrySchema).max(500).optional(),
  replacements: z.array(TextReplacementSchema).max(500).optional(),
  dictationRetentionDays: z.number().int().min(1).max(90).optional(),
  autoRunImageInput: z.boolean().optional(),
  autoRunVideoInput: z.boolean().optional(),
  copyPromptAfterAnnotate: z.boolean().optional(),
  clipboardPromptTemplate: z.string().max(4000).nullable().optional(),
  captureVideoRetentionDays: z.number().int().min(1).max(365).optional(),
  meetingDetectionEnabled: z.boolean().optional(),
  meetingDetectionMode: MeetingDetectionModeSchema.optional(),
  meetingAppPolicies: z.record(z.string(), MeetingPolicySchema).optional(),
  defaultMeetingProjectId: z.uuid().nullable().optional(),
  lastMeetingProjectId: z.uuid().nullable().optional(),
  handoff: HandoffConfigPatchSchema.optional(),
});
export type AmbientCaptureConfigPatch = z.infer<typeof AmbientCaptureConfigPatchSchema>;

export const DEFAULT_AMBIENT_CAPTURE_CONFIG: AmbientCaptureConfig = AmbientCaptureConfigSchema.parse({});

export function normalizeAmbientCaptureConfig(input: unknown): AmbientCaptureConfig {
  let candidate = input ?? {};
  if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
    const record = candidate as Record<string, unknown>;
    const dictationHotkey = record.dictationHotkey;
    if (dictationHotkey && typeof dictationHotkey === 'object' && !Array.isArray(dictationHotkey) && !('trigger' in dictationHotkey)) {
      const legacyTrigger: HotkeyTriggerMode = record.dictationMode === 'toggle' ? 'tap' : 'hold';
      candidate = {
        ...record,
        dictationHotkey: {
          ...(dictationHotkey as Record<string, unknown>),
          trigger: legacyTrigger,
        },
      };
    }
  }
  const parsed = AmbientCaptureConfigSchema.safeParse(candidate);
  return parsed.success ? parsed.data : DEFAULT_AMBIENT_CAPTURE_CONFIG;
}

export const MeetingAudioScopeSchema = z.object({
  mode: z.enum(['app', 'window', 'system']),
  label: z.string().trim().min(1).max(160),
  bundleId: z.string().trim().max(200).optional(),
  pid: z.number().int().positive().optional(),
  windowTitle: z.string().trim().max(240).optional(),
});

export type MeetingAudioScope = z.infer<typeof MeetingAudioScopeSchema>;
