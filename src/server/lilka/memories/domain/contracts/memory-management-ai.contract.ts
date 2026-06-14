import type { UUID } from '@/server/shared/types/uuid';

export type MemoryManagementConfig = {
  agentId: UUID;
  model: unknown;
  fallbackModels?: unknown[];
  systemPrompt: string;
  temperature?: number | null;
  reasoningEffort?: number | null;
};

export type RunMemoryManagementInput = {
  config: MemoryManagementConfig;
  userPrompt: string;
  tools: unknown;
  maxSteps: number;
};

export type GenerateMemoryManagementTextInput = {
  config: MemoryManagementConfig;
  userPrompt: string;
  maxOutputTokens?: number;
};

export abstract class MemoryManagementConfigContract {
  abstract query(): Promise<MemoryManagementConfig | null>;
}

export abstract class MemoryManagementAiContract {
  abstract run(input: RunMemoryManagementInput): Promise<void>;
  abstract generateText(input: GenerateMemoryManagementTextInput): Promise<string>;
}
