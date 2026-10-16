import { describe, expect, test, mock, beforeEach, afterEach } from 'bun:test';
import { DataSource } from 'typeorm';
import { HookDecisionEvaluationService } from '@/server/lilka/hooks/domain/services/hook-decision-evaluation.service';
import type { HookPlanDefinition } from '@/server/lilka/hooks/application/planning/effective-hook-plan-resolver';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { LocalSecretVaultService } from '@/server/lilka/secrets/domain/services/local-secret-vault.service';

describe('HookDecisionEvaluationService', () => {
  const originalFetch = globalThis.fetch;
  beforeEach(() => {
    globalThis.fetch = mock(async () => ({
      ok: true,
      json: async () => ({
        answers: {
          run_gate: { type: 'noul', noul: 0.91 },
        },
      }),
    })) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test('enriches metadata when project System One is enabled', async () => {
    const projectId = '11111111-1111-4111-8111-111111111111';
    const dataSource = {
      getRepository: () => ({
        findOne: async () => ({
          id: projectId,
          systemOneSettings: {
            version: 1,
            enabled: true,
            provider: 'openai-compat',
            baseUrl: 'http://127.0.0.1:1235/v1',
            model: 'laya-typed-decisions',
            secretName: 'SYSTEM_ONE_API_KEY',
            timeoutMs: 5_000,
            onProviderError: 'failOpen',
          },
        }),
      }),
    } as unknown as DataSource;
    const secrets = {
      resolvePrincipalId: async () => 'user-1',
      resolveUserProjectByName: async () => 'test-key',
    } as unknown as LocalSecretVaultService;
    const service = new HookDecisionEvaluationService(dataSource, secrets);
    const definitions: HookPlanDefinition[] = [
      {
        id: '22222222-2222-4222-8222-222222222222',
        ownerType: 'agent',
        ownerId: '33333333-3333-4333-8333-333333333333',
        event: 'user_message_before',
        resolution: 'override',
        enabled: true,
        order: 0,
        condition: null,
        decisionPrelude: {
          inputTemplate: '{{event.name}}',
          questions: [{ kind: 'noul', id: 'run_gate', prompt: 'Run?' }],
        },
        revision: 1,
        actions: [],
      },
    ];
    const metadata = await service.enrichMetadata({
      projectId,
      eventName: 'user_message_before',
      event: { boundary: 'message', phase: 'before', operationId: 'op', planRevision: 0, trigger: 'conversation' },
      state: {},
      definitions,
    });
    expect(metadata).toEqual({ decision: { run_gate: { probability: 0.91 } } });
  });
});
