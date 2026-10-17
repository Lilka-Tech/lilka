import { describe, expect, it, mock } from 'bun:test';
import { CommandTools } from '@/server/lilka/tools/outbound/tools/lilka/command.tools';
import { ModelTools } from '@/server/lilka/tools/outbound/tools/lilka/model.tools';

const projectId = 'c9724581-7127-4b44-8f88-b1c695587adc';
const id = 'c9724581-7127-4b44-8f88-b1c695587add';
const registry = (definitions: Map<string, any>) => ({ register: (name: string, definition: any) => definitions.set(name, definition) }) as any;
describe('Command tools scope and native validation', () => {
  it('uses only active project for list, update and delete', async () => {
    const definitions = new Map<string, any>();
    const list = mock(async () => []);
    const update = mock(async () => ({}));
    const remove = mock(async () => ({}));
    new CommandTools(
      registry(definitions),
      {} as any,
      { execute: list } as any,
      {} as any,
      { execute: update } as any,
      { execute: remove } as any,
    ).registerAll();
    await expect(definitions.get('list_commands').execute({ projectId })).rejects.toThrow('active project');
    await definitions.get('list_commands').execute({ __activeProjectId: projectId, projectId: 'foreign' });
    expect(list).toHaveBeenCalledWith(projectId);
    await definitions.get('update_command').execute({ id, __activeProjectId: projectId, projectId: 'foreign', name: 'Updated' });
    expect(update).toHaveBeenCalledWith(projectId, id, { name: 'Updated' });
    await definitions.get('delete_command').execute({ id, __activeProjectId: projectId, projectId: 'foreign' });
    expect(remove).toHaveBeenCalledWith(projectId, id);
  });
});
describe('Model tools native contracts', () => {
  it('validates prices and strips unrecognized credential properties', async () => {
    const definitions = new Map<string, any>();
    const create = mock(async () => ({ id }));
    const update = mock(async () => ({ id }));
    new ModelTools(
      registry(definitions),
      {} as any,
      { mapModelSummary: (model: any) => model } as any,
      { execute: create } as any,
      { execute: update } as any,
      {} as any,
      {
        execute: async () => [
          {
            id: projectId,
            name: 'No models yet',
            configurationRequired: true,
            billingMode: 'unknown',
            apiKey: 'PRIVATE',
            authFields: [{ value: 'SECRET' }],
            baseUrl: 'PRIVATE URL',
          },
        ],
      } as any,
    ).registerAll();
    await expect(definitions.get('create_model').execute({ providerId: projectId, name: 'Example', pricePerMTokensIn: -1 })).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
    await definitions.get('update_model').execute({ id, name: 'New name', apiKey: 'do-not-forward', providerId: projectId });
    expect(update).toHaveBeenCalledWith(id, { name: 'New name' });
    await definitions.get('update_model').execute({ id, pricePerMTokensIn: null });
    expect(update).toHaveBeenCalledWith(id, { pricePerMTokensIn: null });
    expect(definitions.get('update_model').parametersSchema.properties.pricePerMTokensIn.type).toEqual(['number', 'null']);
    expect(await definitions.get('list_model_providers').execute({})).toEqual([
      { id: projectId, name: 'No models yet', configurationRequired: true, billingMode: 'unknown' },
    ]);
  });
});
