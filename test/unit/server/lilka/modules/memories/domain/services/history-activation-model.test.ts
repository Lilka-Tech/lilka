import 'reflect-metadata';
import { expect, it, mock } from 'bun:test';
import { HistoryRouter } from '@/server/lilka/memories/inbound/routers/history.router';

it('updates an enabled capture budget without treating it as a new activation', async () => {
  const configure = mock(async () => {});
  const validateAgency = mock(async () => {
    throw new Error('Unexpected activation');
  });
  const sync = mock(async () => {});
  const history = { setting: async () => ({ policy: { enabled: true }, chroniclesEnabled: true, rules: [] }), configure };
  const router = new HistoryRouter(history as any, { validateAgency } as any, { sync } as any, {} as any);
  router.overview = async () => ({}) as any;
  await router.configure({ policy: { enabled: true, maxReadCalls: 50 }, processingDisclosureAccepted: false } as any);
  expect(configure).toHaveBeenCalledTimes(1);
  expect(sync).toHaveBeenCalledTimes(1);
  expect(validateAgency).not.toHaveBeenCalled();
});

it('requires vision when Chronicles is enabled after capture and never persists rejected activation', async () => {
  const configure = mock(async () => {});
  const validateAgency = mock(async (_purpose: string, images: boolean) => {
    if (images) throw new Error('Vision required');
  });
  const history = { setting: async () => ({ policy: { enabled: true }, chroniclesEnabled: false, rules: [] }), configure };
  const router = new HistoryRouter(history as any, { validateAgency } as any, {} as any, {} as any);
  await expect(router.configure({ chroniclesEnabled: true, processingDisclosureAccepted: true })).rejects.toThrow('Vision required');
  expect(validateAgency.mock.calls.at(-1)?.[0]).toBe('chronicle');
  expect(validateAgency.mock.calls.at(-1)?.[1]).toBe(true);
  expect(configure).not.toHaveBeenCalled();
});

it('considers linked capture for project Chronicle activation', async () => {
  const projectId = 'project';
  const validateAgency = mock(async (_purpose: string, images: boolean) => {
    if (images) throw new Error('Vision required');
  });
  const history = {
    setting: async (id?: string) =>
      id ? { chroniclesEnabled: false, policy: { enabled: false } } : { policy: { enabled: true }, rules: [{ projectId, authorized: true }] },
  };
  const router = new HistoryRouter(history as any, { validateAgency } as any, {} as any, {} as any);
  await expect(router.configure({ projectId, chroniclesEnabled: true, processingDisclosureAccepted: true })).rejects.toThrow('Vision required');
  expect(validateAgency.mock.calls.at(-1)?.[0]).toBe('chronicle');
  expect(validateAgency.mock.calls.at(-1)?.[1]).toBe(true);
});

it('rejects a new capture link to enabled project Chronicles without vision before saving', async () => {
  const configure = mock(async () => {});
  const validateAgency = mock(async () => {
    throw new Error('Vision required');
  });
  const history = { setting: async (id?: string) => (id ? { chroniclesEnabled: true } : { policy: { enabled: true }, rules: [] }), configure };
  const router = new HistoryRouter(history as any, { validateAgency } as any, {} as any, {} as any);
  await expect(router.configure({ rules: [{ id: 'rule', kind: 'app', pattern: 'editor', projectId: 'project', authorized: true }] } as any)).rejects.toThrow(
    'Vision required',
  );
  expect(validateAgency.mock.calls.at(-1)?.[0]).toBe('chronicle');
  expect(validateAgency.mock.calls.at(-1)?.[1]).toBe(true);
  expect(configure).not.toHaveBeenCalled();
});

it('checks existing project links when capture is enabled later', async () => {
  const configure = mock(async () => {});
  const validateAgency = mock(async () => {
    throw new Error('Vision required');
  });
  const history = {
    setting: async (id?: string) => (id ? { chroniclesEnabled: true } : { policy: { enabled: false }, rules: [{ projectId: 'project', authorized: true }] }),
    configure,
  };
  const router = new HistoryRouter(history as any, { validateAgency } as any, {} as any, {} as any);
  await expect(router.configure({ policy: { enabled: true }, processingDisclosureAccepted: true } as any)).rejects.toThrow('Vision required');
  expect(validateAgency.mock.calls.at(-1)?.[0]).toBe('chronicle');
  expect(validateAgency.mock.calls.at(-1)?.[1]).toBe(true);
  expect(configure).not.toHaveBeenCalled();
});
