import { describe, expect, it } from 'bun:test';
import { AppearanceModule } from '@/server/marketplace/appearance/appearance.module';
import { AppearanceIconController } from '@/server/marketplace/appearance/inbound/controllers/appearance-icon.controller';
import { AppearanceThemeController } from '@/server/marketplace/appearance/inbound/controllers/appearance-theme.controller';
import { createTestApp } from './setup';

describe('Marketplace appearance contract', () => {
  it('persists and returns native appearance theme payloads with marketplaceId', async () => {
    const { app } = await createTestApp([AppearanceModule]);
    const controller = app.get(AppearanceThemeController);

    const published = await controller.publishAppearanceTheme({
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

    const downloaded = await controller.getAppearanceTheme(published.marketplaceId);
    expect(downloaded).toEqual(published);

    await app.close();
  });

  it('serves appearance theme publish and download over the REST contract Lilka calls', async () => {
    const { app } = await createTestApp([AppearanceModule]);
    await app.listen(0);
    const baseUrl = await app.getUrl();

    const publishResponse = await fetch(`${baseUrl}/appearance-themes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'HTTP Ocean',
        tokens: { background: '#001122' },
      }),
    });
    const published = await publishResponse.json();

    expect(publishResponse.status).toBe(201);
    expect(published.marketplaceId).toBeDefined();

    const downloadResponse = await fetch(`${baseUrl}/appearance-themes/${published.marketplaceId}`);
    const downloaded = await downloadResponse.json();

    expect(downloadResponse.status).toBe(200);
    expect(downloaded).toEqual(published);

    await app.close();
  });

  it('persists and returns native appearance icon payloads with marketplaceId', async () => {
    const { app } = await createTestApp([AppearanceModule]);
    const controller = app.get(AppearanceIconController);

    const published = await controller.publishAppearanceIcon({
      name: 'Product Icons',
      description: null,
      definition: { fileExtensions: { ts: 'typescript' } },
      assets: { typescript: '<svg />' },
      fallback: { file: 'default-file' },
    });

    expect(published.id).toBeDefined();
    expect(published.marketplaceId).toBeDefined();
    expect(published.definition).toEqual({ fileExtensions: { ts: 'typescript' } });

    const downloaded = await controller.getAppearanceIcon(published.marketplaceId);
    expect(downloaded).toEqual(published);

    await app.close();
  });

  it('updates existing marketplace appearance records when marketplaceId is supplied', async () => {
    const { app } = await createTestApp([AppearanceModule]);
    const controller = app.get(AppearanceThemeController);

    const first = await controller.publishAppearanceTheme({
      marketplaceId: '11111111-1111-4111-8111-111111111111',
      name: 'First',
      tokens: { foreground: '#fff' },
    });

    const second = await controller.publishAppearanceTheme({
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
