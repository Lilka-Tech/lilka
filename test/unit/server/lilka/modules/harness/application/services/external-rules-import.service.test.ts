import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ExternalRulesImportService } from '@/server/lilka/harness/application/services/external-rules-import.service';
import { DotAgentsFileMutex } from '@/server/lilka/memories/domain/services/dotagents-file-mutex';

const roots: string[] = [];

async function fixture(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'lilka-external-rules-'));
  roots.push(root);
  for (const [name, content] of Object.entries(files)) await writeFile(join(root, name), content, 'utf8');
  return root;
}

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe('ExternalRulesImportService', () => {
  const service = () => new ExternalRulesImportService(new DotAgentsFileMutex());

  it('previews unscoped guidance as behavior lines without writing', async () => {
    const root = await fixture({ 'CLAUDE.md': '# Style\n\nAlways use bun.\nNever force-push.\n' });
    const preview = await service().preview(join(root, '.agents'), join(root, 'CLAUDE.md'));
    expect(preview.source).toBe('claude');
    expect(preview.behavior).toEqual(['Always use bun.', 'Never force-push.']);
    expect(preview.domains).toEqual([]);
    expect(await readFile(join(root, '.agents', 'agents.md'), 'utf8').catch(() => null)).toBeNull();
  });

  it('applies behavior idempotently to agents.md', async () => {
    const root = await fixture({ 'GEMINI.md': 'Prefer small diffs.\n' });
    const scope = join(root, '.agents');
    const first = await service().apply(scope, join(root, 'GEMINI.md'));
    expect(first.behaviorWritten).toBe(1);
    await service().apply(scope, join(root, 'GEMINI.md'));
    const agents = await readFile(join(scope, 'agents.md'), 'utf8');
    expect(agents.match(/Prefer small diffs\./g)).toHaveLength(1);
    expect(agents).toContain('## Imported from GEMINI.md');
  });

  it('imports globbed cursor rules as a domain event', async () => {
    const root = await fixture({
      'rules.mdc': '---\ndescription: Auth rules\nglobs: ["src/auth/**"]\n---\n\nRotate tokens every 15 minutes.\n',
    });
    const scope = join(root, '.agents');
    const result = await service().apply(scope, join(root, 'rules.mdc'));
    expect(result.domainsWritten).toBe(1);
    const overview = await readFile(join(scope, 'memories', 'domains', 'auth-rules', 'overview.md'), 'utf8');
    expect(overview).toContain('src/auth/**');
    const event = await readFile(join(scope, 'memories', 'domains', 'auth-rules', 'imported-rules.md'), 'utf8');
    expect(event).toContain('Rotate tokens every 15 minutes.');
  });
});
