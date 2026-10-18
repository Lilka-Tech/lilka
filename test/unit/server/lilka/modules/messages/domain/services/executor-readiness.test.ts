import { expect, it } from 'bun:test';
import { diagnoseExecutor } from '@/server/lilka/messages/domain/services/executor-readiness';
const model = (provider: any) => ({ type: 'model', id: 'm', entity: { provider } });
const acp = (command: string) => ({ type: 'acp', id: 'a', entity: { command } });
it('accepts usable ACP and fallback while rejecting empty and placeholder configurations', () => {
  for (const entries of [[], [acp('')], [model({ name: 'openai', baseUrl: 'https://example.com', apiKey: 'qa' })], [model({ name: 'openai', baseUrl: 'https://api.openai.com/v1' })]]) expect(diagnoseExecutor({ resolvedExecutionSequence: entries } as any).status).toBe('unavailable');
  for (const entries of [[acp('cursor-agent')], [model({ name: 'e2e-provider', baseUrl: 'https://api.fake.com/v1', apiKey: 'qa', configurationRequired: true })], [model({ name: 'openai', baseUrl: 'https://example.com' }), acp('cursor-agent')], [model({ name: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'qa' })]]) expect(diagnoseExecutor({ resolvedExecutionSequence: entries } as any)).toMatchObject({ status: 'configured', tested: false, source: 'configuration' });
});
it('reports no secrets and does not mutate the resolved runtime', () => {
  const agent = { resolvedExecutionSequence: [model({ name: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'qa-secret' })] };
  const snapshot = JSON.stringify(agent);
  expect(JSON.stringify(diagnoseExecutor(agent as any))).not.toContain('qa-secret');
  expect(JSON.stringify(agent)).toBe(snapshot);
});
