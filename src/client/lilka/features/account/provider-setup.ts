import type { ProviderResponse } from '@/server/lilka/providers/inbound/dtos/provider.dto';

export function isProviderReady(provider: Pick<ProviderResponse, 'hasApiKey' | 'configurationRequired' | 'authFields'>): boolean {
  if (provider.hasApiKey) return true;
  if (!provider.configurationRequired) return true;
  return provider.authFields?.some((field) => field.configured) ?? false;
}

export function hasAnyConfiguredProvider(providers: ProviderResponse[]): boolean {
  return providers.some(isProviderReady);
}

export function isProviderSetupRoute(pathname: string, search: string): boolean {
  if (pathname !== '/projects') return false;
  const params = new URLSearchParams(search);
  return params.get('view') === 'console' && params.get('section') === 'providers';
}
