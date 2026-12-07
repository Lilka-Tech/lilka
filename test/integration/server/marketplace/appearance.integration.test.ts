import { describe, expect, it } from 'bun:test';
import { CurrentApiUserContract } from '@/server/api/users/domain/contracts/current-api-user.contract';
import { AppearanceModule } from '@/server/marketplace/appearance/appearance.module';
import { AppearanceRouter } from '@/server/marketplace/appearance/inbound/routers/appearance.router';
import { createTestApp } from './setup';

const mockCtx = { externalIdentity: 'test-user', displayName: 'Test', email: 'test@test.com', avatarUrl: null } as any;

class MockCurrentApiUser extends CurrentApiUserContract {
  async requireUserId() {
    return 'test-user-id';
  }
  async optionalUserId() {
    return 'test-user-id';
  }
}

describe('Marketplace appearance contract', () => {
  it('persists and returns native appearance theme payloads with marketplaceId', async () => {
    const { app } = await createTestApp([AppearanceModule], [{ provide: CurrentApiUserContract, useClass: MockCurrentApiUser }]);
    const router = app.get(AppearanceRouter);

    const published = await router.publishTheme(mockCtx, {
      version: '1.0.0',
      name: 'Ocean',
      description: 'Ocean theme',
      tokens: { background: '#001122', foreground: '#ddeeff' },
      background: { type: 'solid' },
      ui: { radius: 8 },
      editor: null,
      preview: null,
    });

    expect(published.id).toBeDefined();
    expect(published.marketplaceId).toBeDefined();
    expect(published.name).toBe('Ocean');

    const downloaded = await router.getTheme(published.marketplaceId);
    expect(downloaded).toEqual(published);

    await app.close();
  });

  it('persists and returns native appearance icon payloads with marketplaceId', async () => {
    const { app } = await createTestApp([AppearanceModule], [{ provide: CurrentApiUserContract, useClass: MockCurrentApiUser }]);
    const router = app.get(AppearanceRouter);

    const published = await router.publishIcon(mockCtx, {
      version: '1.0.0',
      name: 'Product Icons',
      description: null,
      definition: { fileExtensions: { ts: 'typescript' } },
      assets: { typescript: '<svg />' },
      fallback: { file: 'default-file' },
    });

    expect(published.id).toBeDefined();
    expect(published.marketplaceId).toBeDefined();
    expect(published.definition).toEqual({ fileExtensions: { ts: 'typescript' } });

    const downloaded = await router.getIcon(published.marketplaceId);
    expect(downloaded).toEqual(published);

    await app.close();
  });

  it('updates existing marketplace appearance records when marketplaceId is supplied', async () => {
    const { app } = await createTestApp([AppearanceModule], [{ provide: CurrentApiUserContract, useClass: MockCurrentApiUser }]);
    const router = app.get(AppearanceRouter);

    const first = await router.publishTheme(mockCtx, {
      marketplaceId: '11111111-1111-4111-8111-111111111111',
      version: '1.0.0',
      name: 'First',
      tokens: { foreground: '#fff' },
    });

    const second = await router.publishTheme(mockCtx, {
      marketplaceId: first.marketplaceId,
      version: '1.0.1',
      name: 'Second',
      tokens: { foreground: '#000' },
    });

    expect(first.version).toBe('1.0.0');
    expect(second.version).toBe('1.0.1');
    expect(second.id).toBe(first.id);
    expect(second.name).toBe('Second');
    expect(second.tokens.foreground).toBe('#000');

    await app.close();
  });
});
