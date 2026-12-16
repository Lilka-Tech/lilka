import { describe, expect, it } from 'bun:test';
import { PortableDocumentCodec } from '@/server/lilka/harness/portable/portable-document.codec';

describe('PortableDocumentCodec', () => {
  it('round-trips deterministic YAML frontmatter and pure Markdown body without embedded JSON', () => {
    const codec = new PortableDocumentCodec();
    const serialized = codec.serialize({
      frontmatter: { name: 'Reviewer', version: 1, tools: ['git'], generation: { temperature: 0.2 } },
      body: 'Review the change carefully.',
    });
    expect(codec.serialize(codec.parse(serialized))).toBe(serialized);
    expect(serialized).not.toContain('lilka-config');
    expect(serialized).not.toContain('```json');
    expect(serialized).not.toContain('mcp.json');
  });

  it('rejects malformed or unterminated YAML frontmatter', () => {
    const codec = new PortableDocumentCodec();
    expect(() => codec.parse('---\nname: one\nname: two\n---\n')).toThrow();
    expect(() => codec.parse('---\nname: unterminated\n')).toThrow('Unterminated');
  });
});
