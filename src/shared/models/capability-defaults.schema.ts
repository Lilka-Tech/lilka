import { z } from 'zod';
import type { ModelCapability } from './model-capabilities';

export const CAPABILITY_MODEL_SLOTS = [
  'decisions',
  'embeddings',
  'transcription',
  'imageGeneration',
  'imageInput',
  'audioGeneration',
  'audioInput',
  'videoGeneration',
  'videoInput',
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
  imageGeneration: CapabilityModelBindingSchema.nullable().optional(),
  imageInput: CapabilityModelBindingSchema.nullable().optional(),
  audioGeneration: CapabilityModelBindingSchema.nullable().optional(),
  audioInput: CapabilityModelBindingSchema.nullable().optional(),
  videoGeneration: CapabilityModelBindingSchema.nullable().optional(),
  videoInput: CapabilityModelBindingSchema.nullable().optional(),
});

export type DefaultCapabilityModelsMap = z.infer<typeof DefaultCapabilityModelsSchema>;

export const SLOT_REQUIRED_CAPABILITY: Record<CapabilityModelSlot, ModelCapability> = {
  decisions: 'decisions',
  embeddings: 'embeddings',
  transcription: 'transcription',
  imageGeneration: 'image_generation',
  imageInput: 'image_input',
  audioGeneration: 'audio_generation',
  audioInput: 'audio_input',
  videoGeneration: 'video_generation',
  videoInput: 'video_input',
};
