import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';

export type LilkagentCandidate = {
  id: string;
  name: string;
  type?: string | null;
  scopeProjectId?: string | null;
  model?: { id?: string | null } | null;
  acpProvider?: { id?: string | null } | null;
  executionSequence?: Array<{ type: string; id: string }> | null;
};

export type OnboardingProviderCandidate = {
  name: string;
  baseUrl?: string | null;
  hasApiKey?: boolean;
  credentials?: ReadonlyArray<{ configured?: boolean }> | null;
  authFields?: ReadonlyArray<{ configured?: boolean }> | null;
};

const KEYLESS_LOCAL_PROVIDER_NAMES = new Set(['ollama', 'lmstudio', 'llamacpp', 'vllm', 'laya-local']);

export function findGlobalLilkagent<T extends LilkagentCandidate>(agents: readonly T[] | null | undefined): T | null {
  if (!agents?.length) return null;
  const nonSystem = agents.filter((agent) => agent.type !== 'system');
  return (
    nonSystem.find((agent) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase() && !agent.scopeProjectId) ??
    nonSystem.find((agent) => agent.name.toLowerCase() === LILKAGENT_NAME.toLowerCase()) ??
    null
  );
}

/**
 * Returns true when `lilkagent` already has a model or ACP backend assigned.
 * Onboarding runs on the first Home message whenever this returns false.
 */
export function isLilkagentConfigured(agent: LilkagentCandidate | null | undefined): boolean {
  if (!agent) return false;
  if (agent.executionSequence && agent.executionSequence.length > 0) return true;
  if (agent.model?.id) return true;
  if (agent.acpProvider?.id) return true;
  return false;
}

/**
 * Returns true for keyless local inference servers (Ollama, LM Studio, localhost OpenAI-compatible gateways).
 */
export function isKeylessLocalProvider(provider: { name: string; baseUrl?: string | null }): boolean {
  const normalized = provider.name.trim().toLowerCase();
  if (KEYLESS_LOCAL_PROVIDER_NAMES.has(normalized)) return true;
  const baseUrl = provider.baseUrl?.trim().toLowerCase() ?? '';
  return baseUrl.startsWith('http://127.0.0.1') || baseUrl.startsWith('http://localhost') || baseUrl.startsWith('http://[::1]');
}

/**
 * Returns true only when the provider actually has credentials configured (API key, named credential, or auth field).
 * Avoids false positives on seeded cloud providers whose `configurationRequired` flag is false with an empty key.
 */
export function hasConfiguredProviderCredentials(provider: OnboardingProviderCandidate | null | undefined): boolean {
  if (!provider) return false;
  if (provider.hasApiKey) return true;
  if (provider.credentials?.some((credential) => Boolean(credential.configured))) return true;
  if (provider.authFields?.some((field) => Boolean(field.configured))) return true;
  return false;
}

/**
 * Resolves the user's configured display name across local settings, synced account settings,
 * active auth context, and stored browser sessions so onboarding never re-prompts unnecessarily.
 */
export function resolveConfiguredUserName(input: {
  localDisplayName?: string | null;
  activeAccountName?: string | null;
  authUserName?: string | null;
  authUserEmail?: string | null;
  storedApiUserName?: string | null;
  storedMockUserName?: string | null;
}): string {
  const candidates = [
    input.localDisplayName,
    input.activeAccountName,
    input.authUserName,
    input.storedApiUserName,
    input.storedMockUserName,
    input.authUserEmail,
  ];
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (trimmed) return trimmed;
  }
  return '';
}
