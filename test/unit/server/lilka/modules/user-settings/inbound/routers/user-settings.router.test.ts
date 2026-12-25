import { describe, expect, it } from 'bun:test';
import { toUserSettingsResponse } from '@/server/lilka/user-settings/inbound/dtos/user-settings.dto';
import { UserSettingsRouter } from '@/server/lilka/user-settings/inbound/routers/user-settings.router';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('UserSettingsRouter', () => {
  it('delegates queryUserSettings to the proper use-case', async () => {
    const settings = {
      id: 's-1',
      defaultTemperature: 0.7,
      defaultMaxTokens: null,
      defaultTopP: null,
      defaultPresencePenalty: null,
      defaultFrequencyPenalty: null,
      defaultTimeout: 60000,
    } as any;

    const router = new UserSettingsRouter(
      createPinoLoggerMock() as any,
      { execute: async () => settings } as any,
      { execute: async () => settings } as any,
      { execute: async () => settings } as any,
      { execute: async () => ({}) } as any,
      { execute: async () => true } as any,
      { execute: async () => [] } as any,
    );

    const result = await router.queryUserSettings();
    expect(result).toEqual(toUserSettingsResponse(settings));
  });

  it('forwards explicit null defaultTemperature in saveRemotePreferences while skipping undefined', async () => {
    const settings = { id: 's-1', defaultTemperature: 0.7, defaultTimeout: 300_000 } as any;
    const updates: Array<Record<string, unknown>> = [];
    const router = new UserSettingsRouter(
      createPinoLoggerMock() as any,
      { execute: async () => settings } as any,
      { execute: async () => settings } as any,
      {
        execute: async (payload: Record<string, unknown>) => {
          updates.push(payload);
          return { ...settings, ...payload };
        },
      } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    const cleared = await router.saveRemotePreferences({ defaultTemperature: null });
    expect(updates[0]).toEqual({ id: 's-1', defaultTemperature: null });
    expect(cleared.defaultTemperature).toBeNull();

    await router.saveRemotePreferences({ defaultTimeout: 60_000 });
    expect(updates[1]).toEqual({ id: 's-1', defaultTimeout: 60_000 });
    expect('defaultTemperature' in updates[1]).toBe(false);
  });
});

it('serializes account writes, rejects stale revisions and cannot restore A after B synchronization', async () => {
  const settings = { id: 'installation', activeAccountId: null } as any;
  let started!: () => void;
  let release!: () => void;
  const entered = new Promise<void>((resolve) => {
    started = resolve;
  });
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const links: string[] = [];
  const writes: string[] = [];
  const router = new UserSettingsRouter(
    {} as any,
    { execute: async () => settings } as any,
    {} as any,
    {
      execute: async (data: any) => {
        if (data.activeAccountId === 'account-a') {
          started();
          await blocked;
        }
        writes.push(data.activeAccountId);
        settings.activeAccountId = data.activeAccountId;
        return settings;
      },
    } as any,
    {} as any,
    {} as any,
    {} as any,
    {
      link: async (_: string, account: string) => {
        links.push(account);
      },
    } as any,
  );
  const first = router.syncActiveAccount({ userId: 'account-a', clientRevision: 1 });
  const firstOutcome = first.then(
    () => null,
    (error) => error,
  );
  await entered;
  const second = router.syncActiveAccount({ userId: 'account-b', clientRevision: 2 });
  release();
  expect((await firstOutcome)?.message).toContain('stale');
  await second;
  expect(writes).toEqual(['account-a', 'account-b']);
  expect(settings.activeAccountId).toBe('account-b');
  expect(links).toEqual(['account-b']);
  await expect(router.syncActiveAccount({ userId: 'account-a', clientRevision: 1 })).rejects.toThrow('stale');
  await expect(router.syncActiveAccount({ userId: 'account-a' })).rejects.toThrow('stale');
  expect(settings.activeAccountId).toBe('account-b');
});

it('preserves unversioned callers until the first ordered account synchronization and rejects superseded reads before writing', async () => {
  const settings = { id: 'installation', activeAccountId: null } as any;
  let hold = false,
    release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const writes: any[] = [];
  const router = new UserSettingsRouter(
    {} as any,
    {
      execute: async () => {
        if (hold) await blocked;
        return settings;
      },
    } as any,
    {} as any,
    {
      execute: async (data: any) => {
        writes.push(data);
        settings.activeAccountId = data.activeAccountId;
        return settings;
      },
    } as any,
    {} as any,
    {} as any,
    {} as any,
    { link: async () => {} } as any,
  );
  await router.syncActiveAccount({ userId: 'legacy' });
  expect(settings.activeAccountId).toBe('legacy');
  hold = true;
  const obsolete = router.syncActiveAccount({ userId: 'account-a', clientRevision: 10 }).then(
    () => null,
    (error) => error,
  );
  await Promise.resolve();
  await Promise.resolve();
  const latest = router.syncActiveAccount({ userId: null, clientRevision: 11 });
  release();
  expect((await obsolete)?.message).toContain('stale');
  await latest;
  expect(writes.map((value) => value.activeAccountId)).toEqual(['legacy', null]);
});
