import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

const LOCAL_PROVIDERS = new Set<string>([
  ProviderName.OLLAMA,
  ProviderName.LMSTUDIO,
  ProviderName.LLAMACPP,
  ProviderName.VLLM,
  ProviderName.WHISPER_LOCAL,
  'laya-local',
]);
const UNAUTHENTICATED_PROVIDERS = new Set([
  ProviderName.LMSTUDIO,
  ProviderName.OPENCODE,
  ProviderName.OPENROUTER,
  ProviderName.OLLAMA,
  ProviderName.LLAMACPP,
  ProviderName.VLLM,
  ProviderName.WHISPER_LOCAL,
]);

export class ProviderClassifier {
  static isLocal(name: string): boolean {
    return LOCAL_PROVIDERS.has(name);
  }

  static isKnown(name: string): boolean {
    return Object.values(ProviderName).includes(name as ProviderName);
  }

  static isUnauthenticated(name: string): boolean {
    return UNAUTHENTICATED_PROVIDERS.has(name as ProviderName);
  }

  static needsApiKey(name: string): boolean {
    return !ProviderClassifier.isLocal(name) && !ProviderClassifier.isUnauthenticated(name);
  }

  static defaultBillingMode(name: string): ProviderBillingMode {
    if (name === ProviderName.LILKA_FREE) return ProviderBillingMode.FREE;
    if (ProviderClassifier.isLocal(name)) return ProviderBillingMode.LOCAL;
    if (ProviderClassifier.isKnown(name)) return ProviderBillingMode.METERED;
    return ProviderBillingMode.UNKNOWN;
  }
}
