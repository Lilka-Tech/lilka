import { Injectable } from '@nestjs/common';
import { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';

const LOCAL_PROVIDERS = new Set([
  ProviderName.OLLAMA,
  ProviderName.LMSTUDIO,
  ProviderName.LLAMACPP,
  ProviderName.VLLM,
]);
const UNAUTHENTICATED_PROVIDERS = new Set([
  ProviderName.LMSTUDIO,
  ProviderName.OPENCODE,
  ProviderName.OPENROUTER,
  ProviderName.OLLAMA,
  ProviderName.LLAMACPP,
  ProviderName.VLLM,
]);

@Injectable()
export class ProviderClassifierService {
  static isLocalProvider(name: string): boolean {
    return LOCAL_PROVIDERS.has(name as ProviderName);
  }

  static isUnauthenticatedProvider(name: string): boolean {
    return UNAUTHENTICATED_PROVIDERS.has(name as ProviderName);
  }

  static needsApiKey(name: string): boolean {
    return (
      !ProviderClassifierService.isLocalProvider(name) &&
      !ProviderClassifierService.isUnauthenticatedProvider(name)
    );
  }
}
