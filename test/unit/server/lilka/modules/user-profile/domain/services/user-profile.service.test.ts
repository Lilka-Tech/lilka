import { describe, expect, it } from 'bun:test';
import { UserProfileService } from '@/server/lilka/user-profile/domain/services/user-profile.service';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('UserProfileService (facade)', () => {
  it('delegates getOrCreateProfile to GetOrCreateUserProfileUseCase', async () => {
    const entity: any = { id: 'p1' };
    const getOrCreate: any = { execute: async () => entity };
    const link: any = { execute: async () => entity };
    const unlink: any = { execute: async () => entity };

    const service = new UserProfileService(createPinoLoggerMock() as any, getOrCreate, link, unlink);
    const result = await service.getOrCreateProfile();
    expect(result).toBe(entity);
  });

  it('delegates linkProfile to LinkUserProfileUseCase', async () => {
    const entity: any = { id: 'p1', isLinked: true };
    const getOrCreate: any = { execute: async () => entity };
    let received: any = null;
    const link: any = {
      execute: async (data: any) => {
        received = data;
        return entity;
      },
    };
    const unlink: any = { execute: async () => entity };

    const service = new UserProfileService(createPinoLoggerMock() as any, getOrCreate, link, unlink);
    const payload = {
      auth0Id: 'x',
      email: 'a@b.com',
      name: 'n',
      avatarUrl: null,
    };
    const result = await service.linkProfile(payload);
    expect(result).toBe(entity);
    expect(received).toEqual(payload);
  });

  it('delegates unlinkProfile to UnlinkUserProfileUseCase', async () => {
    const entity: any = { id: 'p1', isLinked: false };
    const getOrCreate: any = { execute: async () => entity };
    const link: any = { execute: async () => entity };
    const unlink: any = { execute: async () => entity };

    const service = new UserProfileService(createPinoLoggerMock() as any, getOrCreate, link, unlink);
    const result = await service.unlinkProfile();
    expect(result).toBe(entity);
  });
});
