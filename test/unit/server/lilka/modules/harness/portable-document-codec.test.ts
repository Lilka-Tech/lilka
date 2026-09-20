import { describe, expect, it } from 'bun:test';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PortableDocumentCodec } from '@/server/lilka/harness/portable/portable-document.codec';

describe('PortableDocumentCodec', () => {
  it('round-trips deterministic frontmatter and nested configuration', () => {
    const codec = new PortableDocumentCodec();
    const serialized = codec.serialize({
      frontmatter: { name: 'Reviewer', version: 1, 'lilka:enabled': true },
      body: '# System prompt\n\nReview the change.',
      config: { tools: ['git'], generation: { temperature: 0.2 }, model: { provider: 'openai', name: 'gpt' } },
    });
    expect(codec.serialize(codec.parse(serialized))).toBe(serialized);
    expect(serialized).not.toContain('system-prompt.md');
    expect(serialized).not.toContain('mcp.json');
  });

  it('rejects duplicate fields and duplicate typed configuration', () => {
    const codec = new PortableDocumentCodec();
    expect(() => codec.parse('---\nname: one\nname: two\n---\n')).toThrow('Duplicate');
    expect(() => codec.parse('```lilka-config\n{}\n```\n```lilka-config\n{}\n```\n')).toThrow('Duplicate');
  });

  it('parses and deterministically rewrites every representative Markdown fixture', async () => {
    const codec = new PortableDocumentCodec();
    const fixtureRoot = join(process.cwd(), 'test/fixtures/portable-root');
    const files: string[] = [];
    const visit = async (directory: string): Promise<void> => {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) await visit(path);
        else if (entry.name.endsWith('.md')) files.push(path);
      }
    };
    await visit(fixtureRoot);
    expect(files).toHaveLength(6);
    for (const file of files) {
      const parsed = codec.parse(await readFile(file, 'utf8'));
      expect(codec.serialize(codec.parse(codec.serialize(parsed)))).toBe(codec.serialize(parsed));
    }
  });
});
