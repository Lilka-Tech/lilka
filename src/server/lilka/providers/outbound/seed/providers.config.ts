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

export const CEREBRAS_CONFIG = {
  name: ProviderName.CEREBRAS,
  baseUrl: 'https://api.cerebras.ai/v1',
} as const;

export const SAMBANOVA_CONFIG = {
  name: ProviderName.SAMBANOVA,
  baseUrl: 'https://api.sambanova.ai/v1',
} as const;

export const DEEPINFRA_CONFIG = {
  name: ProviderName.DEEPINFRA,
  baseUrl: 'https://api.deepinfra.com/v1/openai',
} as const;

export const NEBIUS_CONFIG = {
  name: ProviderName.NEBIUS,
  baseUrl: 'https://api.studio.nebius.com/v1',
} as const;

export const BASETEN_CONFIG = {
  name: ProviderName.BASETEN,
  baseUrl: 'https://inference.baseten.co/v1',
} as const;

export const NOVITA_CONFIG = {
  name: ProviderName.NOVITA,
  baseUrl: 'https://api.novita.ai/openai',
} as const;

export const PARASAIL_CONFIG = {
  name: ProviderName.PARASAIL,
  baseUrl: 'https://api.parasail.io/v1',
} as const;

export const SCALEWAY_CONFIG = {
  name: ProviderName.SCALEWAY,
  baseUrl: 'https://api.scaleway.ai/v1',
} as const;

export const CRUSOE_CONFIG = {
  name: ProviderName.CRUSOE,
  baseUrl: 'https://api.crusoe.ai/v1',
} as const;

export const COREWEAVE_CONFIG = {
  name: ProviderName.COREWEAVE,
  baseUrl: 'https://api.coreweave.com/v1',
} as const;

// Azure OpenAI, Amazon Bedrock, and Google Vertex expose deployment-, region-,
// or project-specific endpoints instead of a single shared host, so the seed
// carries a template base URL that each user finalizes in the Providers tab.
export const AZURE_CONFIG = {
  name: ProviderName.AZURE,
  baseUrl: 'https://YOUR_RESOURCE.openai.azure.com/openai/v1',
} as const;

export const BEDROCK_CONFIG = {
  name: ProviderName.BEDROCK,
  baseUrl: 'https://bedrock-runtime.us-east-1.amazonaws.com',
} as const;

export const GOOGLE_VERTEX_CONFIG = {
  name: ProviderName.GOOGLE_VERTEX,
  baseUrl: 'https://us-central1-aiplatform.googleapis.com/v1',
} as const;

export const TYPESAFE_CONFIG = {
  name: ProviderName.TYPESAFE,
  baseUrl: 'https://api.typesafe.ai',
} as const;

export const WHISPER_LOCAL_CONFIG = {
  name: ProviderName.WHISPER_LOCAL,
  baseUrl: 'local://whisper',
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
  CEREBRAS_CONFIG,
  SAMBANOVA_CONFIG,
  DEEPINFRA_CONFIG,
  NEBIUS_CONFIG,
  BASETEN_CONFIG,
  NOVITA_CONFIG,
  PARASAIL_CONFIG,
  SCALEWAY_CONFIG,
  CRUSOE_CONFIG,
  COREWEAVE_CONFIG,
  AZURE_CONFIG,
  BEDROCK_CONFIG,
  GOOGLE_VERTEX_CONFIG,
  TYPESAFE_CONFIG,
  WHISPER_LOCAL_CONFIG,
] satisfies ProviderSeedConfig[];
