import { beforeEach, describe, expect, it } from 'bun:test';
import {
  clearHomePendingOnboarding,
  createPendingOnboarding,
  createProactiveOnboarding,
  hasPendingOnboardingMessage,
  patchHomePendingOnboarding,
  readHomePendingOnboarding,
  writeHomePendingOnboarding,
} from '@/client/lilka/features/home/home-onboarding-state';
import {
  findGlobalLilkagent,
  hasConfiguredProviderCredentials,
  isKeylessLocalProvider,
  isLilkagentConfigured,
  resolveConfiguredUserName,
} from '@/client/lilka/features/home/lilkagent-onboarding.helpers';

describe('lilkagent onboarding helpers', () => {
  beforeEach(() => {
    clearHomePendingOnboarding();
  });

  it('prefers the global lilkagent over project-scoped copies and ignores system agents', () => {
    const result = findGlobalLilkagent([
      { id: 'sys-1', name: 'lilkagent', type: 'system', scopeProjectId: null },
      { id: 'proj-1', name: 'lilkagent', type: 'internal', scopeProjectId: 'p1' },
      { id: 'global-1', name: 'lilkagent', type: 'internal', scopeProjectId: null },
    ]);
    expect(result?.id).toBe('global-1');
  });

  it('requires onboarding when lilkagent has neither model nor ACP configured', () => {
    expect(isLilkagentConfigured(null)).toBe(false);
    expect(isLilkagentConfigured({ id: 'a1', name: 'lilkagent', model: null, acpProvider: null, executionSequence: [] })).toBe(false);
    expect(isLilkagentConfigured({ id: 'a1', name: 'lilkagent', model: { id: 'm1' } })).toBe(true);
    expect(isLilkagentConfigured({ id: 'a1', name: 'lilkagent', acpProvider: { id: 'acp1' } })).toBe(true);
    expect(isLilkagentConfigured({ id: 'a1', name: 'lilkagent', executionSequence: [{ type: 'model', id: 'm1' }] })).toBe(true);
  });

  it('only marks a provider as configured when real credentials are saved', () => {
    expect(hasConfiguredProviderCredentials({ name: 'opencode', hasApiKey: false, credentials: [], authFields: null })).toBe(false);
    expect(hasConfiguredProviderCredentials({ name: 'opencode', hasApiKey: true, credentials: [], authFields: null })).toBe(true);
    expect(
      hasConfiguredProviderCredentials({
        name: 'openai',
        hasApiKey: false,
        credentials: [{ configured: true }],
      }),
    ).toBe(true);
    expect(
      hasConfiguredProviderCredentials({
        name: 'custom-gateway',
        hasApiKey: false,
        authFields: [{ configured: true }],
      }),
    ).toBe(true);
  });

  it('identifies keyless local providers separately from cloud providers', () => {
    expect(isKeylessLocalProvider({ name: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1' })).toBe(true);
    expect(isKeylessLocalProvider({ name: 'private-vllm', baseUrl: 'http://localhost:8000/v1' })).toBe(true);
    expect(isKeylessLocalProvider({ name: 'opencode', baseUrl: 'https://opencode.ai/zen/v1' })).toBe(false);
  });

  it('resolves configured user name across settings, account, and stored sessions', () => {
    expect(resolveConfiguredUserName({ localDisplayName: '  Caleul  ' })).toBe('Caleul');
    expect(resolveConfiguredUserName({ localDisplayName: null, activeAccountName: 'Caleul Cloud' })).toBe('Caleul Cloud');
    expect(resolveConfiguredUserName({ localDisplayName: null, activeAccountName: null, authUserName: 'Caleul Auth' })).toBe('Caleul Auth');
    expect(resolveConfiguredUserName({ storedMockUserName: 'Caleul Mock' })).toBe('Caleul Mock');
    expect(resolveConfiguredUserName({ storedApiUserName: 'Caleul Api' })).toBe('Caleul Api');
    expect(resolveConfiguredUserName({ authUserEmail: 'caleul@lilka.local' })).toBe('caleul@lilka.local');
    expect(resolveConfiguredUserName({ localDisplayName: '   ', activeAccountName: null })).toBe('');
  });

  it('persists and patches pending Home onboarding state until cleared', () => {
    const initial = createPendingOnboarding({ text: 'Oi lilkagent', agentId: 'agent-1' });
    writeHomePendingOnboarding(initial);
    expect(readHomePendingOnboarding()?.text).toBe('Oi lilkagent');
    expect(hasPendingOnboardingMessage(readHomePendingOnboarding())).toBe(true);

    patchHomePendingOnboarding({ mode: 'lilka-free', nameSavedValue: 'Caleul' });
    const updated = readHomePendingOnboarding();
    expect(updated?.text).toBe('Oi lilkagent');
    expect(updated?.mode).toBe('lilka-free');
    expect(updated?.nameSavedValue).toBe('Caleul');

    clearHomePendingOnboarding();
    expect(readHomePendingOnboarding()).toBeNull();
  });

  it('persists proactive onboarding progress before any user message is queued', () => {
    const proactive = createProactiveOnboarding('agent-1');
    expect(hasPendingOnboardingMessage(proactive)).toBe(false);

    const patched = patchHomePendingOnboarding({ mode: 'api-key', selectedProviderId: 'provider-1' }, 'agent-1');
    expect(patched?.agentId).toBe('agent-1');
    expect(patched?.mode).toBe('api-key');
    expect(patched?.selectedProviderId).toBe('provider-1');
    expect(hasPendingOnboardingMessage(patched)).toBe(false);
    expect(readHomePendingOnboarding()?.selectedProviderId).toBe('provider-1');
  });
});
