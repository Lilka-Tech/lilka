import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { UUID } from '@/server/shared/types/uuid';

export type SelfImprovementAgent = {
  id: UUID;
  name: string;
  systemPrompt: string;
  temperature?: number | null;
  reasoningEffort?: number | null;
  model?: {
    name: string;
    provider?: { name?: string; apiKey?: string; baseUrl?: string; authFields?: unknown[] } | null;
  } | null;
};

export abstract class SelfImprovementAgentContract {
  abstract query(): Promise<SelfImprovementAgent | null>;
  abstract toModelConfig(model: NonNullable<SelfImprovementAgent['model']>): AiModelConfig;
}
