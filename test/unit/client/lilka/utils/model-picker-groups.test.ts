import { describe, expect, it } from 'bun:test';
import { groupModelsForPicker } from '@/client/lilka/utils/model-picker-groups';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('groupModelsForPicker', () => {
  const models = [
    { id: '1', name: 'Zeta', provider: { name: 'groq' } },
    { id: '2', name: 'Alpha', provider: { name: 'openai' } },
    { id: '3', name: 'Lilka Free', provider: { name: ProviderName.LILKA_FREE } },
  ];

  it('sorts provider groups alphabetically and models within each group', () => {
    const groups = groupModelsForPicker(models);
    expect(groups.map((group) => group.providerName)).toEqual(['groq', ProviderName.LILKA_FREE, 'openai']);
    expect(groups[0]?.models.map((model) => model.name)).toEqual(['Zeta']);
    expect(groups[2]?.models.map((model) => model.name)).toEqual(['Alpha']);
  });

  it('puts Lilka Free first when configured', () => {
    const groups = groupModelsForPicker(models, { lilkaFreeConfigured: true });
    expect(groups[0]?.providerName).toBe(ProviderName.LILKA_FREE);
  });
});
