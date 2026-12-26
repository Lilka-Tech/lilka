import { describe, expect, it } from 'bun:test';
import {
  classifyConversationTransitionKind,
  decideConversationEngineTransition,
  isRateLimitError,
  resolveEffectiveRateLimitPolicy,
} from '@/server/lilka/messages/domain/services/conversation-engine-transition.policy';
import { RateLimitSwitchPolicy } from '@/server/shared/enums/ai/rate-limit-switch-policy.enum';

describe('ConversationEngineTransitionPolicy (Phase 3)', () => {
  it('reuses native model history when switching OAuth accounts or models', () => {
    const decision = decideConversationEngineTransition({
      current: { kind: 'model', modelId: 'm1', providerName: 'openai-account', credentialId: 'acct-a', label: 'OpenAI A · gpt-5.4' },
      target: { kind: 'model', modelId: 'm1', providerName: 'openai-account', credentialId: 'acct-b', label: 'OpenAI B · gpt-5.4' },
    });
    expect(decision).toEqual({ type: 'reuse' });
    expect(
      classifyConversationTransitionKind(
        { kind: 'model', modelId: 'm1', providerName: 'openai-account', credentialId: 'acct-a', label: 'A' },
        { kind: 'model', modelId: 'm1', providerName: 'openai-account', credentialId: 'acct-b', label: 'B' },
      ),
    ).toBe('account-switch');
  });

  it('switches model in session for the same ACP instance', () => {
    const decision = decideConversationEngineTransition({
      current: { kind: 'acp', acpProviderId: 'cursor-1', registryId: 'cursor', modelSlug: 'claude-4', label: 'Cursor' },
      target: { kind: 'acp', acpProviderId: 'cursor-1', registryId: 'cursor', modelSlug: 'gpt-astra-6.3', label: 'Cursor · gpt-astra-6.3' },
    });
    expect(decision).toEqual({ type: 'switch_model_in_session', modelSlug: 'gpt-astra-6.3' });
  });

  it('restarts and resumes when two ACP instances share registryId and continuationKey (auth_overlay)', () => {
    const decision = decideConversationEngineTransition({
      current: {
        kind: 'acp',
        acpProviderId: 'codex-a',
        registryId: 'codex',
        continuationKey: 'codex:home:/Users/me/.codex',
        label: 'Codex Pessoal',
      },
      target: {
        kind: 'acp',
        acpProviderId: 'codex-b',
        registryId: 'codex',
        continuationKey: 'codex:home:/Users/me/.codex',
        label: 'Codex Trabalho',
      },
    });
    expect(decision.type).toBe('restart_and_resume');
  });

  it('creates with handoff across incompatible harnesses or native-to-ACP switches', () => {
    const acpToAcp = decideConversationEngineTransition({
      current: { kind: 'acp', acpProviderId: 'gemini-1', registryId: 'gemini-cli', continuationKey: 'gemini:home:/a', label: 'Gemini' },
      target: { kind: 'acp', acpProviderId: 'cursor-1', registryId: 'cursor', continuationKey: 'cursor:home:/b', label: 'Cursor' },
    });
    expect(acpToAcp.type).toBe('create_with_handoff');

    const modelToAcp = decideConversationEngineTransition({
      current: { kind: 'model', modelId: 'm1', providerName: 'openai-account', label: 'OpenAI' },
      target: { kind: 'acp', acpProviderId: 'cursor-1', registryId: 'cursor', label: 'Cursor' },
    });
    expect(modelToAcp.type).toBe('create_with_handoff');
  });

  it('rejects unavailable target', () => {
    const decision = decideConversationEngineTransition({
      current: null,
      target: { kind: 'acp', acpProviderId: 'x', label: 'Broken', available: false },
    });
    expect(decision.type).toBe('reject');
  });

  it('resolves rate limit switch policy with agent override taking precedence over user settings', () => {
    expect(resolveEffectiveRateLimitPolicy(null, null)).toBe(RateLimitSwitchPolicy.MANUAL);
    expect(resolveEffectiveRateLimitPolicy({ rateLimitSwitchPolicy: RateLimitSwitchPolicy.PROMPT_CONTINUE }, null)).toBe(RateLimitSwitchPolicy.PROMPT_CONTINUE);
    expect(
      resolveEffectiveRateLimitPolicy(
        { rateLimitSwitchPolicy: RateLimitSwitchPolicy.PROMPT_CONTINUE },
        { rateLimitSwitchPolicy: RateLimitSwitchPolicy.AUTO_FALLBACK },
      ),
    ).toBe(RateLimitSwitchPolicy.AUTO_FALLBACK);
  });

  it('detects 429 and quota errors across HTTP and ACP errors', () => {
    expect(isRateLimitError({ status: 429 })).toBe(true);
    expect(isRateLimitError(new Error('Usage limit reached for account'))).toBe(true);
    expect(isRateLimitError(new Error('Syntax error'))).toBe(false);
  });
});
