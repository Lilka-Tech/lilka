import { describe, expect, it } from 'bun:test';
import { AppearanceModule } from '@/server/api/appearance/appearance.module';
import { AppearanceRouter } from '@/server/api/appearance/inbound/routers/appearance.router';
import { createTestApp } from './setup';

describe('Marketplace appearance contract', () => {
  it('persists and returns native appearance theme payloads with marketplaceId', async () => {
    const { app } = await createTestApp([AppearanceModule]);
    const router = app.get(AppearanceRouter);

    const published = await router.publishTheme({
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
    const { app } = await createTestApp([AppearanceModule]);
    const router = app.get(AppearanceRouter);

    const published = await router.publishIcon({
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
    const { app } = await createTestApp([AppearanceModule]);
    const router = app.get(AppearanceRouter);

    const first = await router.publishTheme({
      marketplaceId: '11111111-1111-4111-8111-111111111111',
      name: 'First',
      tokens: { foreground: '#fff' },
    });

    const second = await router.publishTheme({
      marketplaceId: first.marketplaceId,
      name: 'Second',
      tokens: { foreground: '#000' },
    });

    expect(second.id).toBe(first.id);
    expect(second.name).toBe('Second');
    expect(second.tokens.foreground).toBe('#000');

    await app.close();
  });
});
