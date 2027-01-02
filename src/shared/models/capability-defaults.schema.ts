import { z } from 'zod';
import type { ModelCapability } from './model-capabilities';

export const CAPABILITY_MODEL_SLOTS = [
  'decisions',
  'embeddings',
  'transcription',
  'transcriptCleanup',
  'imageGeneration',
  'imageInput',
  'audioGeneration',
  'audioInput',
  'videoGeneration',
  'videoInput',
  'live',
] as const;

export type CapabilityModelSlot = (typeof CAPABILITY_MODEL_SLOTS)[number];

export const CapabilityModelBindingSchema = z.object({
  modelId: z.uuid(),
  credentialId: z.string().trim().min(1).max(200).nullable().optional(),
});

export type CapabilityModelBinding = z.infer<typeof CapabilityModelBindingSchema>;

export const DefaultCapabilityModelsSchema = z.object({
  decisions: CapabilityModelBindingSchema.nullable().optional(),
  embeddings: CapabilityModelBindingSchema.nullable().optional(),
  transcription: CapabilityModelBindingSchema.nullable().optional(),
  transcriptCleanup: CapabilityModelBindingSchema.nullable().optional(),
  imageGeneration: CapabilityModelBindingSchema.nullable().optional(),
  imageInput: CapabilityModelBindingSchema.nullable().optional(),
  audioGeneration: CapabilityModelBindingSchema.nullable().optional(),
  audioInput: CapabilityModelBindingSchema.nullable().optional(),
  videoGeneration: CapabilityModelBindingSchema.nullable().optional(),
  videoInput: CapabilityModelBindingSchema.nullable().optional(),
  live: CapabilityModelBindingSchema.nullable().optional(),
});

export type DefaultCapabilityModelsMap = z.infer<typeof DefaultCapabilityModelsSchema>;

export const SLOT_REQUIRED_CAPABILITY: Record<CapabilityModelSlot, ModelCapability> = {
  decisions: 'decisions',
  embeddings: 'embeddings',
  transcription: 'transcription',
  transcriptCleanup: 'text_generation',
  imageGeneration: 'image_generation',
  imageInput: 'image_input',
  audioGeneration: 'audio_generation',
  audioInput: 'audio_input',
  videoGeneration: 'video_generation',
  videoInput: 'video_input',
  live: 'live',
};

const AgentModelSlotRefSchema = z.string().trim().min(1).max(200).nullable().optional();

export const AGENT_CAPABILITY_MODEL_KEYS = [
  'support',
  'decisions',
  'embeddings',
  'transcription',
  'image',
  'vision',
  'audio',
  'audioInput',
  'video',
  'videoInput',
] as const;

export type AgentCapabilityModelKey = (typeof AGENT_CAPABILITY_MODEL_KEYS)[number];

export const AgentCapabilityModelsSchema = z
  .object({
    support: AgentModelSlotRefSchema,
    decisions: AgentModelSlotRefSchema,
    embeddings: AgentModelSlotRefSchema,
    transcription: AgentModelSlotRefSchema,
    image: AgentModelSlotRefSchema,
    vision: AgentModelSlotRefSchema,
    audio: AgentModelSlotRefSchema,
    audioInput: AgentModelSlotRefSchema,
    video: AgentModelSlotRefSchema,
    videoInput: AgentModelSlotRefSchema,
  })
  .strict();

export type AgentCapabilityModelsConfig = z.infer<typeof AgentCapabilityModelsSchema>;

export const NullableAgentCapabilityModelsSchema = AgentCapabilityModelsSchema.nullable().optional();

export function normalizeAgentCapabilityModels(input: Record<string, string | null | undefined> | null | undefined): AgentCapabilityModelsConfig | null {
  if (!input || typeof input !== 'object') return null;
  const normalized: Partial<Record<AgentCapabilityModelKey, string>> = {};
  for (const key of AGENT_CAPABILITY_MODEL_KEYS) {
    const raw = input[key];
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    normalized[key] = trimmed;
  }
  return Object.keys(normalized).length > 0 ? normalized : null;
}

export function resolveCascadedModelSlot(overrideRef: string | null | undefined, agentRef: string | null | undefined): string | null {
  const override = overrideRef?.trim() ?? '';
  if (override === 'disabled') return 'disabled';
  if (override && override !== 'inherit') return override;
  const agent = agentRef?.trim() ?? '';
  if (agent === 'disabled') return 'disabled';
  if (agent && agent !== 'inherit') return agent;
  return null;
}
