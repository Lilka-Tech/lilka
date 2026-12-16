import { expect, mock, test } from 'bun:test';
import { UserSettingsRepository } from '@/server/lilka/user-settings/domain/repositories/user-settings.repository';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { DesktopTrpcContext } from '@/server/lilka/user-settings/inbound/middlewares/desktop-trpc.context';

test('desktop context reads only identity and immediately reflects account changes', async () => {
  let activeAccountId: string | null = null;
  const findOne = mock(async () => ({ id: 'installation', activeAccountId }));
  const readPreferences = mock(async () => {
    throw new Error('Preferences must not load for request identity');
  });
  const repository = new UserSettingsRepository({} as never, { findOne } as never, { find: readPreferences } as never);
  const execute = mock(async () => {
    throw new Error('Existing identity must not trigger bootstrap');
  });
  const context = new DesktopTrpcContext(repository, { execute } as unknown as GetOrCreateDefaultUserSettingsUseCase);

  expect(await context.create({} as never)).toEqual({ userId: 'installation' });
  activeAccountId = 'account';
  expect(await context.create({} as never)).toEqual({ userId: 'account' });
  activeAccountId = null;
  expect(await context.create({} as never)).toEqual({ userId: 'installation' });
  expect(findOne.mock.calls).toEqual(Array.from({ length: 3 }, () => [{ where: {}, select: { id: true, activeAccountId: true } }]));
  expect(readPreferences).not.toHaveBeenCalled();
  expect(execute).not.toHaveBeenCalled();
});

test('desktop context initializes the installation only when no settings exist', async () => {
  const execute = mock(async () => ({ id: 'new-installation', activeAccountId: null }));
  const context = new DesktopTrpcContext(
    { findFirstIdentity: async () => null } as unknown as UserSettingsRepository,
    { execute } as unknown as GetOrCreateDefaultUserSettingsUseCase,
  );
  expect(await context.create({} as never)).toEqual({ userId: 'new-installation' });
  expect(execute).toHaveBeenCalledTimes(1);
});
