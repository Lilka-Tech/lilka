import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UserConfigProjectorService } from '@/server/lilka/providers/domain/services/user-config-projector.service';
import { UserConfigFileService } from '@/server/lilka/user-settings/domain/services/user-config-file.service';

const roots: string[] = [];
const previousHome = process.env.LILKA_AGENTS_HOME;

async function fixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'lilka-user-config-projector-'));
  roots.push(root);
  process.env.LILKA_AGENTS_HOME = root;
  return root;
}

afterEach(async () => {
  if (previousHome === undefined) delete process.env.LILKA_AGENTS_HOME;
  else process.env.LILKA_AGENTS_HOME = previousHome;
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe('UserConfigProjectorService', () => {
  it('writes the secret to .env and only a reference to config.yaml', async () => {
    const root = await fixture();
    const projector = new UserConfigProjectorService(new UserConfigFileService());
    await projector.project({ name: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-test', credentials: [] });

    const config = await readFile(join(root, 'config.yaml'), 'utf8');
    expect(config).toContain('id: openai');
    expect(config).toContain(`api_key: \${LILKA_OPENAI_API_KEY}`);
    expect(config).not.toContain('sk-test');
    expect(await readFile(join(root, '.env'), 'utf8')).toContain('LILKA_OPENAI_API_KEY=sk-test');
    expect(await readFile(join(root, '.env.example'), 'utf8')).toContain('LILKA_OPENAI_API_KEY=');
  });

  it('removes the provider and its unreferenced env key', async () => {
    const root = await fixture();
    const projector = new UserConfigProjectorService(new UserConfigFileService());
    await projector.project({ name: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-test', credentials: [] });
    await projector.remove('openai');

    expect(await readFile(join(root, 'config.yaml'), 'utf8')).not.toContain('id: openai');
    expect(await readFile(join(root, '.env'), 'utf8')).not.toContain('LILKA_OPENAI_API_KEY');
  });
});
