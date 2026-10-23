import { expect, it } from 'bun:test';
import { diagnoseExecutor } from '@/server/lilka/messages/domain/services/executor-readiness';

const model = (provider: any) => ({ type: 'model', id: 'm', entity: { provider } });
const acp = (command: string) => ({ type: 'acp', id: 'a', entity: { command } });
it('accepts usable ACP and fallback while rejecting empty and placeholder configurations', () => {
  for (const entries of [
    [],
    [acp('')],
    [model({ name: 'openai', baseUrl: 'https://example.com', apiKey: 'qa' })],
    [model({ name: 'openai', baseUrl: 'https://api.openai.com/v1' })],
  ])
    expect(diagnoseExecutor({ resolvedExecutionSequence: entries } as any).status).toBe('unavailable');
  for (const entries of [
    [acp('cursor-agent')],
    [model({ name: 'e2e-provider', baseUrl: 'https://api.fake.com/v1', apiKey: 'qa', configurationRequired: true })],
    [model({ name: 'openai', baseUrl: 'https://example.com' }), acp('cursor-agent')],
    [model({ name: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'qa' })],
  ])
    expect(diagnoseExecutor({ resolvedExecutionSequence: entries } as any)).toMatchObject({ status: 'configured', tested: false, source: 'configuration' });
});
it('reports no secrets and does not mutate the resolved runtime', () => {
  const agent = { resolvedExecutionSequence: [model({ name: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'qa-secret' })] };
  const snapshot = JSON.stringify(agent);
  expect(JSON.stringify(diagnoseExecutor(agent as any))).not.toContain('qa-secret');
  expect(JSON.stringify(agent)).toBe(snapshot);
});

it('diagnoses a router through concrete participants without requiring a facade endpoint or exposing keys', () => {
  const candidateId = '00000000-0000-4000-8000-000000000001';
  const judgeId = '00000000-0000-4000-8000-000000000002';
  const credentialId = '00000000-0000-4000-8000-000000000003';
  const candidate = {
    id: candidateId,
    name: 'Candidate',
    interactionKind: 'generative',
    provider: {
      name: 'openai',
      baseUrl: 'https://api.fake.com/v1',
      apiKey: 'primary-secret',
      credentials: [{ id: credentialId, apiKey: 'selected-secret', name: 'Selected' }],
    },
  };
  const judge = {
    id: judgeId,
    name: 'Judge',
    interactionKind: 'choice',
    provider: { name: 'typesafe', baseUrl: 'https://api.fake.com/v1', apiKey: 'judge-secret' },
  };
  const entity = {
    provider: { name: 'custom-models', baseUrl: '' },
    routerConfig: {
      version: 1,
      candidates: [{ type: 'model', id: candidateId, credentialId }],
      decisionModel: { type: 'model', id: judgeId },
      mode: 'select',
      timeoutMs: 1000,
      decisionTimeoutMs: 1000,
      maxOutputTokens: 1000,
      criteria: 'Correctness',
    },
    routerParticipants: [candidate, judge],
  };
  const agent = { resolvedExecutionSequence: [{ type: 'model', id: 'router', entity }] } as any;
  expect(diagnoseExecutor(agent)).toMatchObject({ status: 'configured', tested: false });
  expect(JSON.stringify(diagnoseExecutor(agent))).not.toContain('secret');
  candidate.provider.credentials[0].apiKey = '';
  expect(diagnoseExecutor(agent)).toMatchObject({
    status: 'unavailable',
    resources: expect.arrayContaining([{ id: candidateId, kind: 'model', status: 'template', reason: 'credential-missing' }]),
  });
  candidate.provider.credentials[0].apiKey = 'selected-secret';
  entity.routerParticipants = [candidate];
  expect(diagnoseExecutor(agent)).toMatchObject({
    status: 'unavailable',
    resources: expect.arrayContaining([{ id: judgeId, kind: 'model', status: 'template', reason: 'model-missing' }]),
  });
  agent.resolvedExecutionSequence.push(acp('usable-fallback'));
  expect(diagnoseExecutor(agent).status).toBe('configured');
});
