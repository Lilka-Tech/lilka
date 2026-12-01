import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { HistoryCurationService } from '@/server/lilka/memories/domain/services/history-curation.service';

it('requires configured curation agencies and never looks up an external memory runtime', async () => {
  const lookup = mock(() => {
    throw new Error('External runtime lookup is forbidden');
  });
  const service = new HistoryCurationService(
    { getRepository: () => ({ find: async () => [], findOneBy: async () => ({ id: '00000000-0000-4000-8000-000000000101' }) }) } as any,
    { setting: async () => ({ chronicleModelId: null }) } as any,
    {} as any,
    { get: lookup } as any,
    {} as any,
  );
  await expect(
    service.validateAgency('memory', false, '00000000-0000-4000-8000-000000000101', null, { type: 'user', id: '00000000-0000-4000-8000-000000000099' }),
  ).rejects.toThrow('flat explicit agency graph');
  await expect(service.validateAgency('chronicle', false)).rejects.toThrow('Chronicle Curation');
  expect(lookup).not.toHaveBeenCalled();
});

it('keeps Chronicle runtime binding isolated to the captured principal and project', async () => {
  let principal = 'account-a';
  const settings = new Map<string, any>([
    [
      'account-a:project-a',
      { id: 's-a', version: 1, scopeType: 'project', scopeId: 'project-a', chroniclesEnabled: false, policy: { enabled: false }, rules: [] },
    ],
    [
      'account-b:project-a',
      { id: 's-b', version: 1, scopeType: 'project', scopeId: 'project-a', chroniclesEnabled: false, policy: { enabled: false }, rules: [] },
    ],
  ]);
  const history = {
    principal: async () => principal,
    setting: async (projectId: string) => settings.get(`${principal}:${projectId}`),
    configure: async (input: any) => {
      const target = settings.get(`${principal}:${input.projectId}`);
      Object.assign(target, { chronicleModelId: input.chronicleModelId });
      return target;
    },
  };
  const service = new HistoryCurationService({} as any, history as any, {} as any, {} as any, {} as any);
  service.validateAgency = async () => [] as any;
  await service.configureChronicleRuntime({ projectId: 'project-a', modelId: 'model-a', expectedPrincipal: 'account-a' });
  principal = 'account-b';
  await service.configureChronicleRuntime({ projectId: 'project-a', modelId: 'model-b', expectedPrincipal: 'account-b' });
  expect(settings.get('account-a:project-a').chronicleModelId).toBe('model-a');
  expect(settings.get('account-b:project-a').chronicleModelId).toBe('model-b');
  await expect(service.configureChronicleRuntime({ projectId: 'project-a', modelId: 'model-c', expectedPrincipal: 'account-a' })).rejects.toThrow(
    'account changed',
  );
  expect(settings.get('account-a:project-a').chroniclesEnabled).toBe(false);
});

it('rejects a captured Chronicle batch after switching the authenticated account', async () => {
  const service = new HistoryCurationService(
    {
      getRepository() {
        throw new Error('must not resolve another account runtime');
      },
    } as any,
    { principal: async () => 'account-b' } as any,
    {} as any,
    {} as any,
    {} as any,
  );
  await expect(service.validateAgency('chronicle', false, undefined, 'model-a', { type: 'user', id: 'account-a' }, 'account-a')).rejects.toThrow(
    'account changed',
  );
});
it('validates image capability when replacing an active Chronicle runtime', async () => {
  const configure = mock();
  const service = new HistoryCurationService(
    {} as any,
    {
      principal: async () => 'account-a',
      setting: async (project: string) =>
        project
          ? { id: 's', version: 1, scopeType: 'project', scopeId: project, chroniclesEnabled: true }
          : { policy: { enabled: true }, rules: [{ authorized: true, projectId: 'project-a' }] },
      configure,
    } as any,
    {} as any,
    {} as any,
    {} as any,
  );
  let requestedImages = false;
  service.validateAgency = async (_purpose, images) => {
    requestedImages = images;
    throw new Error('image-capable model required');
  };
  await expect(service.configureChronicleRuntime({ projectId: 'project-a', modelId: 'text-only', expectedPrincipal: 'account-a' })).rejects.toThrow(
    'image-capable',
  );
  expect(requestedImages).toBe(true);
  expect(configure).not.toHaveBeenCalled();
});
