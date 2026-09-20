import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import type { ProviderAuthField } from '@/server/shared/types/ai-provider.type';

export type ProviderSeedConfig = {
  name: ProviderName | string;
  baseUrl: string;
  authFields?: ProviderAuthField[];
};

export const OPENCODE_CONFIG = {
  name: ProviderName.OPENCODE,
  baseUrl: 'https://opencode.ai/zen/v1',
} as const;

export const OPENROUTER_CONFIG = {
  name: ProviderName.OPENROUTER,
  baseUrl: 'https://openrouter.ai/api/v1',
} as const;

export const OPENAI_CONFIG = {
  name: ProviderName.OPENAI,
  baseUrl: 'https://api.openai.com/v1',
} as const;

export const ANTHROPIC_CONFIG = {
  name: ProviderName.ANTHROPIC,
  baseUrl: 'https://api.anthropic.com/v1',
} as const;

export const GOOGLE_CONFIG = {
  name: ProviderName.GOOGLE,
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
} as const;

export const TOGETHER_CONFIG = {
  name: ProviderName.TOGETHER,
  baseUrl: 'https://api.together.xyz/v1',
} as const;

export const REPLICATE_CONFIG = {
  name: ProviderName.REPLICATE,
  baseUrl: 'https://api.replicate.com/v1',
} as const;

export const GROQ_CONFIG = {
  name: ProviderName.GROQ,
  baseUrl: 'https://api.groq.com/openai/v1',
} as const;

export const MISTRAL_CONFIG = {
  name: ProviderName.MISTRAL,
  baseUrl: 'https://api.mistral.ai/v1',
} as const;

export const COHERE_CONFIG = {
  name: ProviderName.COHERE,
  baseUrl: 'https://api.cohere.ai/v1',
} as const;

export const HUGGINGFACE_CONFIG = {
  name: ProviderName.HUGGINGFACE,
  baseUrl: 'https://api-inference.huggingface.co',
} as const;

export const LMSTUDIO_CONFIG = {
  name: ProviderName.LMSTUDIO,
  baseUrl: 'http://localhost:1234/v1',
} as const;

export const OLLAMA_CONFIG = {
  name: ProviderName.OLLAMA,
  baseUrl: 'http://localhost:11434/v1',
} as const;

export const NVIDIA_NIM_CONFIG = {
  name: ProviderName.NVIDIA_NIM,
  baseUrl: 'https://integrate.api.nvidia.com/v1',
} as const;

export const APPLE_INTELLIGENCE_CONFIG = {
  name: ProviderName.APPLE_INTELLIGENCE,
  baseUrl: 'http://localhost:8080/v1',
} as const;

export const TYPESAFE_CONFIG = {
  name: ProviderName.TYPESAFE,
  baseUrl: 'https://api.typesafe.ai',
} as const;

export const ALL_PROVIDER_CONFIGS = [
  OPENCODE_CONFIG,
  OPENROUTER_CONFIG,
  OPENAI_CONFIG,
  ANTHROPIC_CONFIG,
  GOOGLE_CONFIG,
  TOGETHER_CONFIG,
  REPLICATE_CONFIG,
  GROQ_CONFIG,
  MISTRAL_CONFIG,
  COHERE_CONFIG,
  HUGGINGFACE_CONFIG,
  LMSTUDIO_CONFIG,
  OLLAMA_CONFIG,
  NVIDIA_NIM_CONFIG,
  TYPESAFE_CONFIG,
] satisfies ProviderSeedConfig[];
