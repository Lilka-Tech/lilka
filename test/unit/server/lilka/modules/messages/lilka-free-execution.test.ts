import { describe, expect, it, mock } from 'bun:test';
import { LilkaFreeExecutionService } from '@/server/lilka/messages/domain/services/lilka-free-execution.service';
import { AgentAdapter } from '@/server/lilka/messages/outbound/adapters/agent.adapter';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

const facade = { id: 'free', name: 'Lilka Free', interactionKind: 'generative' as const, provider: { name: ProviderName.LILKA_FREE } };
const model = (id: string, name: string, provider: string, apiKey?: string) => ({
  id,
  name,
  interactionKind: 'generative' as const,
  provider: { name: provider, apiKey },
});
const agent = () =>
  ({
    id: 'agent',
    model: facade,
    acpOptions: { model: 'paid-model', mode: 'plan' },
    resolvedExecutionSequence: [
      { type: 'model', id: facade.id, entity: facade },
      { type: 'model', id: 'paid', entity: model('paid', 'paid', 'openai', 'key') },
    ],
  }) as any;
function build(models: any[] = []) {
  const readModels = mock(async () => models);
  return { service: new LilkaFreeExecutionService({ findAll: readModels } as any), readModels };
}

describe('Lilka Free execution', () => {
  it('resolves only curated remote HTTP free models and excludes local, paid, choice and non-curated models', async () => {
    const groq = model('a-groq', 'llama', 'groq', 'key');
    const openrouter = model('b-openrouter', 'test/model:free', 'openrouter', 'key');
    const kilo = { ...model('c-kilo', 'kilo-auto/free', ProviderName.KILO_GATEWAY), pricePerMTokensIn: 0, pricePerMTokensOut: 0 };
    const { service } = build([
      facade,
      groq,
      openrouter,
      kilo,
      model('paid-or', 'test/paid', 'openrouter', 'key'),
      model('no-key', 'free', 'nvidia-nim'),
      model('paid-api', 'paid', 'openai', 'key'),
      { ...model('local-ollama', 'llama3.3', ProviderName.OLLAMA), pricePerMTokensIn: 0, pricePerMTokensOut: 0 },
      { ...model('choice', 'decision', 'groq', 'key'), interactionKind: 'choice' },
    ]);
    const source = agent();
    const result = await service.resolve(source);
    expect(result.resolvedExecutionSequence.map((entry: any) => entry.id)).toEqual(['a-groq', 'b-openrouter', 'c-kilo']);
    expect(result.resolvedExecutionSequence.every((entry: any) => entry.type === 'model')).toBe(true);
    expect(result.acpOptions).toBeNull();
    expect(result.lilkaFreeRouting).toBe(true);
    expect(result.model).toBe(facade);
    expect(source.acpOptions).toEqual({ model: 'paid-model', mode: 'plan' });
    expect(source.resolvedExecutionSequence[0].entity).toBe(facade);
  });
  it('leaves ordinary providers unchanged and does not read the free catalog', async () => {
    const { service, readModels } = build();
    const source = { resolvedExecutionSequence: [{ type: 'model', entity: model('paid', 'paid', 'openai', 'key') }] } as any;
    expect(await service.resolve(source)).toBe(source);
    expect(readModels).not.toHaveBeenCalled();
  });
  it('returns actionable setup guidance when the pool is empty', async () => {
    await expect(build([facade]).service.resolve(agent())).rejects.toThrow('Configurar Lilka Free');
  });
  it('defaults unconfigured agents to Lilka Free when the remote HTTP pool is available', async () => {
    const groq = model('groq', 'llama', 'groq', 'key');
    const { service } = build([facade, groq]);
    const source = { id: 'blank', type: 'internal', resolvedExecutionSequence: [] } as any;
    const result = await service.resolve(source);
    expect(result.lilkaFreeRouting).toBe(true);
    expect(result.resolvedExecutionSequence?.map((entry: any) => entry.id)).toEqual(['groq']);
  });
  it('leaves unconfigured agents unchanged when the free pool is empty', async () => {
    const { service } = build([facade]);
    const source = { id: 'blank', type: 'internal', resolvedExecutionSequence: [] } as any;
    expect(await service.resolve(source)).toBe(source);
  });
  it('refreshes the pool for each execution after credentials or availability change', async () => {
    const available: any[] = [model('groq', 'llama', 'groq', 'key')];
    const { service } = build(available);
    expect((await service.resolve(agent())).resolvedExecutionSequence).toHaveLength(1);
    available.splice(0);
    await expect(service.resolve(agent())).rejects.toThrow('Nenhum recurso gratuito HTTP');
  });
  it('expands the virtual provider through the production Agent adapter while keeping stored configuration unchanged', async () => {
    const source = agent();
    const { service } = build([model('groq', 'llama', 'groq', 'key')]);
    const adapter = new AgentAdapter({ info() {}, debug() {}, error() {} } as any, { execute: async () => source } as any, service);
    const result = await adapter.queryAgentById('agent');
    expect(result.resolvedExecutionSequence?.[0].id).toBe('groq');
    expect(result.lilkaFreeRouting).toBe(true);
    expect(source.resolvedExecutionSequence[0].id).toBe('free');
  });
});

it('skips rejected resources and starts the next turn with the successful fallback', async () => {
  const { FreeResourceReadinessService } = await import('@/server/lilka/messages/domain/services/free-resource-readiness.service');
  const readiness = new FreeResourceReadinessService({} as never);
  const first = model('a-first', 'first', 'groq', 'key');
  const selected = model('z-selected', 'selected', 'groq', 'key');
  const service = new LilkaFreeExecutionService({ findAll: async () => [first, selected] } as never, readiness);
  readiness.recordFailure('model', first.id, [first.name, first.provider], new Error('connection closed'));
  readiness.recordSuccess('model', selected.id, [selected.name, selected.provider]);
  expect((await service.resolve(agent())).resolvedExecutionSequence?.map((entry: any) => entry.id)).toEqual(['z-selected']);
  // A credential change makes a rejected resource eligible without displacing the working fallback.
  first.provider.apiKey = 'updated';
  expect((await service.resolve(agent())).resolvedExecutionSequence?.map((entry: any) => entry.id)).toEqual(['z-selected', 'a-first']);
});
