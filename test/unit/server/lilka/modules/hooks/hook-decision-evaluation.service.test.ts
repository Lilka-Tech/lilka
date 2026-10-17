import { describe, expect, it, mock } from 'bun:test';
import { HookDecisionEvaluationService } from '@/server/lilka/hooks/domain/services/hook-decision-evaluation.service';

describe('removed Hook System 1 compatibility shim', () => {
  for (const enabled of [false, true]) {
    it(`never reads settings, secrets or calls a provider when legacy enabled=${enabled}`, async () => {
      const settings = mock(() => {
        throw new Error('must not read configured engine');
      });
      const secrets = mock(() => {
        throw new Error('must not resolve secrets');
      });
      const service = new HookDecisionEvaluationService({ getRepository: settings }, { resolvePrincipalId: secrets });
      const result = await service.enrichMetadata({
        projectId: 'legacy',
        eventName: 'session_start',
        event: {} as never,
        state: { systemOneSettings: { enabled } },
        definitions: [],
      });
      expect(result).toEqual({});
      expect(settings).not.toHaveBeenCalled();
      expect(secrets).not.toHaveBeenCalled();
    });
  }
});
