import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

const LOCAL_PROVIDERS = new Set<string>([
  ProviderName.OLLAMA,
  ProviderName.LMSTUDIO,
  ProviderName.LLAMACPP,
  ProviderName.VLLM,
  ProviderName.WHISPER_LOCAL,
  ProviderName.LOCAL_ONNX,
  'laya-local',
]);
const KEYLESS_FREE_API_PROVIDERS = new Set<string>([ProviderName.KILO_GATEWAY, ProviderName.OVHCLOUD]);
const UNAUTHENTICATED_PROVIDERS = new Set<string>([
  ProviderName.LMSTUDIO,
  ProviderName.OPENCODE,
  ProviderName.OPENROUTER,
  ProviderName.KILO_GATEWAY,
  ProviderName.OVHCLOUD,
  ProviderName.OLLAMA,
  ProviderName.LLAMACPP,
  ProviderName.VLLM,
  ProviderName.WHISPER_LOCAL,
  ProviderName.LOCAL_ONNX,
]);
const TEMPLATE_BASE_URL_PATTERN = /YOUR_RESOURCE|YOUR_ACCOUNT_ID/i;

export class ProviderClassifier {
  static isLocal(name: string): boolean {
    return LOCAL_PROVIDERS.has(name);
  }

  static isKeylessFreeApi(name: string): boolean {
    return KEYLESS_FREE_API_PROVIDERS.has(name.toLowerCase());
  }

  static hasUnconfiguredBaseUrlTemplate(baseUrl?: string | null): boolean {
    return TEMPLATE_BASE_URL_PATTERN.test(baseUrl ?? '');
  }

  static isKnown(name: string): boolean {
    return Object.values(ProviderName).includes(name as ProviderName);
  }

  static isUnauthenticated(name: string): boolean {
    return UNAUTHENTICATED_PROVIDERS.has(name.toLowerCase());
  }

  static needsApiKey(name: string): boolean {
    return !ProviderClassifier.isLocal(name) && !ProviderClassifier.isUnauthenticated(name);
  }

  static defaultBillingMode(name: string): ProviderBillingMode {
    if (name === ProviderName.LILKA_FREE || ProviderClassifier.isKeylessFreeApi(name)) return ProviderBillingMode.FREE;
    if (ProviderClassifier.isLocal(name)) return ProviderBillingMode.LOCAL;
    if (ProviderClassifier.isKnown(name)) return ProviderBillingMode.METERED;
    return ProviderBillingMode.UNKNOWN;
  }
}
