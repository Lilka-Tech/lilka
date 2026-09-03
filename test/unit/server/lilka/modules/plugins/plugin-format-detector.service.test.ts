import { afterEach, describe, expect, it } from 'bun:test';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PluginFormatDetectorService } from '@/server/lilka/plugins/domain/services/plugin-format-detector.service';

const roots: string[] = [];
async function fixture(files: Record<string, string>) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-plugin-detector-'));
  roots.push(root);
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  }
  return root;
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('PluginFormatDetectorService', () => {
  it('detects a Claude plugin root', async () => {
    const root = await fixture({ '.claude-plugin/plugin.json': '{"name":"demo"}' });
    const result = await new PluginFormatDetectorService().detect(root);
    expect(result).toEqual({ kind: 'plugin', format: 'claude', root });
  });

  it('detects a Codex marketplace manifest', async () => {
    const root = await fixture({
      '.agents/plugins/marketplace.json': JSON.stringify({
        plugins: [{ name: 'demo', source: { source: 'local', path: './plugins/demo' } }],
      }),
      'plugins/demo/.codex-plugin/plugin.json': '{"name":"demo"}',
    });
    const result = await new PluginFormatDetectorService().detect(root);
    expect(result.kind).toBe('marketplace');
    if (result.kind === 'marketplace') {
      expect(result.format).toBe('codex');
      expect(result.plugins).toEqual([{ name: 'demo', description: '', sourcePath: 'plugins/demo' }]);
    }
  });

  it('detects a Claude marketplace plugin rooted at ./', async () => {
    const root = await fixture({
      '.claude-plugin/marketplace.json': JSON.stringify({
        plugins: [{ name: 'mattpocock-skills', source: './', description: 'Skills bundle' }],
      }),
      '.claude-plugin/plugin.json': '{"name":"mattpocock-skills","version":"1.0.0"}',
    });
    const result = await new PluginFormatDetectorService().detect(root);
    expect(result.kind).toBe('marketplace');
    if (result.kind === 'marketplace') {
      expect(result.format).toBe('claude');
      expect(result.plugins).toEqual([{ name: 'mattpocock-skills', description: 'Skills bundle', sourcePath: '.' }]);
    }
    const plugin = await new PluginFormatDetectorService().detectPluginAt(root, 'claude');
    expect(plugin.root).toBe(root);
  });
});
