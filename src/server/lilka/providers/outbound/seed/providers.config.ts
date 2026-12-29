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

export const OPENCODE_ZEN_CONFIG = {
  name: ProviderName.OPENCODE_ZEN,
  baseUrl: 'https://opencode.ai/inference/openai/v1',
} as const;

export const OPENROUTER_CONFIG = {
  name: ProviderName.OPENROUTER,
  baseUrl: 'https://openrouter.ai/api/v1',
} as const;

export const KILO_GATEWAY_CONFIG = {
  name: ProviderName.KILO_GATEWAY,
  baseUrl: 'https://api.kilo.ai/api/gateway',
} as const;

export const OVHCLOUD_CONFIG = {
  name: ProviderName.OVHCLOUD,
  baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1',
} as const;

export const FREEAI_CONFIG = {
  name: ProviderName.FREEAI,
  baseUrl: 'https://www.freeai.com/api/v1',
} as const;

export const RUNCRATE_CONFIG = {
  name: ProviderName.RUNCRATE,
  baseUrl: 'https://api.runcrate.ai/v1',
} as const;

export const VAAYA_CONFIG = {
  name: ProviderName.VAAYA,
  baseUrl: 'https://vaaya.ai/api/llm/v1',
} as const;

export const FREEINFERENCE_CONFIG = {
  name: ProviderName.FREEINFERENCE,
  baseUrl: 'https://freeinference.org/v1',
} as const;

export const KIMCHI_CONFIG = {
  name: ProviderName.KIMCHI,
  baseUrl: 'https://llm.kimchi.dev/openai/v1',
} as const;

export const POOLSIDE_CONFIG = {
  name: ProviderName.POOLSIDE,
  baseUrl: 'https://inference.poolside.ai/v1',
} as const;

export const ZAI_CONFIG = {
  name: ProviderName.ZAI,
  baseUrl: 'https://api.z.ai/api/paas/v4',
} as const;

export const GONKA_CONFIG = {
  name: ProviderName.GONKA,
  baseUrl: 'https://proxy.gonkabroker.com/v1',
} as const;

export const CLOUDFLARE_CONFIG = {
  name: ProviderName.CLOUDFLARE,
  baseUrl: 'https://api.cloudflare.com/client/v4/accounts/YOUR_ACCOUNT_ID/ai/v1',
} as const;

export const ZENMUX_CONFIG = {
  name: ProviderName.ZENMUX,
  baseUrl: 'https://zenmux.ai/api/v1',
} as const;

export const ROUTEWAY_CONFIG = {
  name: ProviderName.ROUTEWAY,
  baseUrl: 'https://api.routeway.ai/v1',
} as const;

export const ANYROUTER_CONFIG = {
  name: ProviderName.ANYROUTER,
  baseUrl: 'https://anyrouter.dev/api/v1',
} as const;

export const ORCAROUTER_CONFIG = {
  name: ProviderName.ORCAROUTER,
  baseUrl: 'https://api.orcarouter.ai/v1',
} as const;

export const AGNES_CONFIG = {
  name: ProviderName.AGNES,
  baseUrl: 'https://apihub.agnes-ai.com/v1',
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
  baseUrl: 'https://router.huggingface.co/v1',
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
  baseUrl: 'https://api.typesafe.ai/v1',
} as const;

export const WHISPER_LOCAL_CONFIG = {
  name: ProviderName.WHISPER_LOCAL,
  baseUrl: 'local://whisper',
} as const;

export const LOCAL_ONNX_CONFIG = {
  name: ProviderName.LOCAL_ONNX,
  baseUrl: 'local://onnx',
} as const;

export const ALL_PROVIDER_CONFIGS = [
  OPENCODE_CONFIG,
  OPENCODE_ZEN_CONFIG,
  OPENROUTER_CONFIG,
  KILO_GATEWAY_CONFIG,
  OVHCLOUD_CONFIG,
  FREEAI_CONFIG,
  RUNCRATE_CONFIG,
  VAAYA_CONFIG,
  FREEINFERENCE_CONFIG,
  KIMCHI_CONFIG,
  POOLSIDE_CONFIG,
  ZAI_CONFIG,
  GONKA_CONFIG,
  CLOUDFLARE_CONFIG,
  ZENMUX_CONFIG,
  ROUTEWAY_CONFIG,
  ANYROUTER_CONFIG,
  ORCAROUTER_CONFIG,
  AGNES_CONFIG,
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
  LOCAL_ONNX_CONFIG,
] satisfies ProviderSeedConfig[];
