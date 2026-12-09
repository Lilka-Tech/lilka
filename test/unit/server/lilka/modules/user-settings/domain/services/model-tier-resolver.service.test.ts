import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModelTierResolverService } from '@/server/lilka/user-settings/domain/services/model-tier-resolver.service';
import { UserConfigFileService } from '@/server/lilka/user-settings/domain/services/user-config-file.service';

const roots: string[] = [];
const previousHome = process.env.LILKA_AGENTS_HOME;

async function fixture(config: string): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'lilka-model-tiers-'));
  roots.push(root);
  process.env.LILKA_AGENTS_HOME = root;
  await writeFile(join(root, 'config.yaml'), config, 'utf8');
}

afterEach(async () => {
  if (previousHome === undefined) delete process.env.LILKA_AGENTS_HOME;
  else process.env.LILKA_AGENTS_HOME = previousHome;
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe('ModelTierResolverService', () => {
  it('resolves each tier from ~/.agents/config.yaml', async () => {
    await fixture('tiers:\n  default: openai/gpt-5\n  system1: ollama/qwen3\n  reasoning: anthropic/sonnet\n');
    const resolver = new ModelTierResolverService(new UserConfigFileService());
    expect(await resolver.resolve('system1')).toEqual({
      tier: 'system1',
      effectiveTier: 'system1',
      reference: 'ollama/qwen3',
      providerId: 'ollama',
      modelName: 'qwen3',
    });
    expect((await resolver.resolveAll()).map((entry) => entry.tier)).toEqual(['system1', 'reasoning', 'default']);
  });

  it('falls back to the default tier and reports the effective tier', async () => {
    await fixture('tiers:\n  default: openai/gpt-5\n');
    const resolver = new ModelTierResolverService(new UserConfigFileService());
    const resolved = await resolver.resolve('reasoning');
    expect(resolved?.effectiveTier).toBe('default');
    expect(resolved?.reference).toBe('openai/gpt-5');
  });

  it('returns null when no default model exists', async () => {
    await fixture('providers: []\n');
    const resolver = new ModelTierResolverService(new UserConfigFileService());
    expect(await resolver.resolve('system1')).toBeNull();
  });
});
