import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

export type ProviderStatusFilter = 'all' | 'configured' | 'local' | 'needs-setup';
export type ProviderTypeFilter = 'all' | 'built-in' | 'custom';

export interface ProviderFilterable {
  id: string;
  name: string;
  baseUrl: string;
  billingMode: ProviderBillingMode;
  hasApiKey?: boolean;
  credentials?: Array<{ id: string; name: string; configured: boolean }>;
  authFields?: Array<{ configured: boolean }> | null;
}

const SYSTEM_PROVIDER_NAMES = new Set<string>(Object.values(ProviderName));
const LOCAL_PROVIDER_NAMES = new Set(['ollama', 'lmstudio', 'llamacpp', 'vllm', 'whisper-local', 'local-onnx', 'laya-local']);
const KEYLESS_FREE_PROVIDER_NAMES = new Set<string>([ProviderName.KILO_GATEWAY, ProviderName.OVHCLOUD]);

export function isSystemProvider(name: string): boolean {
  return SYSTEM_PROVIDER_NAMES.has(name.toLowerCase());
}

export function isLocalProvider(name: string, billingMode?: ProviderBillingMode): boolean {
  return billingMode === ProviderBillingMode.LOCAL || LOCAL_PROVIDER_NAMES.has(name.toLowerCase());
}

export function isKeylessFreeProvider(name: string): boolean {
  return KEYLESS_FREE_PROVIDER_NAMES.has(name.toLowerCase());
}

export function providerHasAuth(provider: Pick<ProviderFilterable, 'hasApiKey' | 'credentials' | 'authFields'>): boolean {
  return Boolean(
    provider.hasApiKey || provider.credentials?.some((credential) => credential.configured) || provider.authFields?.some((field) => field.configured),
  );
}

export function isTestingEnvironmentProvider(provider: Pick<ProviderFilterable, 'name' | 'baseUrl'>): boolean {
  const name = provider.name.toLowerCase();
  const urlWithoutTld = provider.baseUrl.toLowerCase().replace(/\.dev(?=\/|$|:)/g, '');
  const hay = `${name} ${urlWithoutTld}`;
  return (
    /(?:^|[-_./\s])(sandbox|staging|stage|mock|test|testing|local\.test)(?:$|[-_./\s])/.test(hay) ||
    hay.includes('.internal') ||
    hay.includes('example.invalid')
  );
}

export function isProviderActive(provider: ProviderFilterable): boolean {
  return providerHasAuth(provider) || isLocalProvider(provider.name, provider.billingMode) || isKeylessFreeProvider(provider.name);
}

export interface ProviderKpis {
  total: number;
  configured: number;
  custom: number;
  local: number;
}

export function computeProviderKpis(providers: readonly ProviderFilterable[]): ProviderKpis {
  let configured = 0;
  let custom = 0;
  let local = 0;
  for (const provider of providers) {
    if (isProviderActive(provider)) configured += 1;
    if (!isSystemProvider(provider.name)) custom += 1;
    if (isLocalProvider(provider.name, provider.billingMode)) local += 1;
  }
  return { total: providers.length, configured, custom, local };
}

function sortRank(provider: ProviderFilterable): number {
  if (!isSystemProvider(provider.name)) return 0;
  if (providerHasAuth(provider)) return 1;
  if (isLocalProvider(provider.name, provider.billingMode)) return 2;
  if (isKeylessFreeProvider(provider.name)) return 3;
  return 4;
}

export function sortProvidersForDisplay<T extends ProviderFilterable>(providers: readonly T[], displayName: (name: string) => string): T[] {
  return [...providers].sort((a, b) => {
    const rankDiff = sortRank(a) - sortRank(b);
    if (rankDiff !== 0) return rankDiff;
    return displayName(a.name).localeCompare(displayName(b.name));
  });
}

export function filterProviders<T extends ProviderFilterable>(
  providers: readonly T[],
  options: {
    search: string;
    status: ProviderStatusFilter;
    type: ProviderTypeFilter;
    displayName: (name: string) => string;
  },
): T[] {
  const term = options.search.trim().toLowerCase();
  return providers.filter((provider) => {
    const custom = !isSystemProvider(provider.name);
    if (options.type === 'built-in' && custom) return false;
    if (options.type === 'custom' && !custom) return false;

    const local = isLocalProvider(provider.name, provider.billingMode);
    const active = isProviderActive(provider);
    if (options.status === 'configured' && !active) return false;
    if (options.status === 'local' && !local) return false;
    if (options.status === 'needs-setup' && active) return false;

    if (!term) return true;
    const hay = `${provider.name} ${options.displayName(provider.name)} ${provider.baseUrl}`.toLowerCase();
    return hay.includes(term);
  });
}
