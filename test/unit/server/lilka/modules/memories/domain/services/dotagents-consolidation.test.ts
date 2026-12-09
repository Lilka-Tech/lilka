import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsConsolidationService } from '@/server/lilka/memories/domain/services/dotagents-consolidation.service';
import { DotAgentsFileMutex } from '@/server/lilka/memories/domain/services/dotagents-file-mutex';
import { MemoryPolicyConfigSchema, parseConsolidatedUntil } from '@/server/shared/dotagents/dotagents-memory.schema';

const roots: string[] = [];

async function fixture(lines: string[]): Promise<{ root: string; facts: string }> {
  const root = await mkdtemp(join(tmpdir(), 'lilka-dotagents-consolidation-'));
  roots.push(root);
  const facts = join(root, 'memory', 'facts', '2026-12-08-caleul.md');
  await mkdir(join(root, 'memory', 'facts'), { recursive: true });
  await writeFile(facts, lines.join('\n'), 'utf8');
  return { root, facts };
}

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe('DotAgentsConsolidationService', () => {
  it('routes facts into behavior, domain and discard, then checkpoints and prunes', async () => {
    const { root, facts } = await fixture(['[09:00:00] Always run bun instead of npm', '[09:01:00] Auth tokens rotate every 15 minutes', '[09:02:00] Noise']);
    const service = new DotAgentsConsolidationService(new DotAgentsFileMutex());
    const result = await service.consolidate(
      root,
      async (fact) => {
        if (fact.text.includes('bun')) return { classification: 'behavior', content: fact.text };
        if (fact.text.includes('tokens')) return { classification: 'domain', target: 'auth', event: 'token-rotation', content: fact.text };
        return { classification: 'discard' };
      },
      MemoryPolicyConfigSchema.parse({ retention: { chronicle_period: 'daily' } }),
    );

    expect(result.processed).toBe(3);
    expect(result.behavior).toBe(1);
    expect(result.domain).toBe(1);
    expect(result.discarded).toBe(1);
    expect(await readFile(join(root, 'agents.md'), 'utf8')).toContain('- Always run bun instead of npm');
    const event = await readFile(join(root, 'memory', 'domains', 'auth', 'token-rotation.md'), 'utf8');
    expect(event).toContain('[AXI-01]');
    expect(await readFile(facts, 'utf8')).toContain('dotagents:consolidated-until: 09:02:00');
    expect(await readFile(facts, 'utf8')).not.toContain('Always run bun');
    expect(await readFile(join(root, 'memory', 'chronicles', '2026-12-08.md'), 'utf8')).toContain('Always run bun');
  });

  it('keeps the checkpoint before unclassified facts', async () => {
    const { root, facts } = await fixture(['[10:00:00] Known', '[10:05:00] Unknown']);
    const service = new DotAgentsConsolidationService(new DotAgentsFileMutex());
    const result = await service.consolidate(
      root,
      async (fact) => (fact.text === 'Unknown' ? null : { classification: 'behavior', content: fact.text }),
      MemoryPolicyConfigSchema.parse({ retention: { auto_prune_consolidated: false } }),
    );

    expect(result.processed).toBe(1);
    expect(result.pending).toBe(1);
    expect(parseConsolidatedUntil(await readFile(facts, 'utf8'))).toBe('10:00:00');
    // A second pass retries the unclassified fact.
    const second = await service.consolidate(root, async () => ({ classification: 'discard' }), MemoryPolicyConfigSchema.parse({}));
    expect(second.processed).toBe(1);
  });
});
