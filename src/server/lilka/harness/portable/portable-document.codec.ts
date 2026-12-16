import { parse, stringify } from 'yaml';

export interface PortableMarkdownDocument {
  frontmatter: Record<string, unknown>;
  body: string;
}

/**
 * Minimal YAML-frontmatter + Markdown codec. No embedded JSON config blocks.
 */
export class PortableDocumentCodec {
  parse(source: string): PortableMarkdownDocument {
    const normalized = source.replaceAll('\r\n', '\n');
    let frontmatter: Record<string, unknown> = {};
    let markdown = normalized;
    if (normalized.startsWith('---\n')) {
      const end = normalized.indexOf('\n---', 4);
      if (end < 0) throw new Error('Unterminated portable frontmatter');
      const afterClose = normalized.slice(end + 4);
      if (afterClose.length > 0 && !afterClose.startsWith('\n')) throw new Error('Unterminated portable frontmatter');
      const raw = parse(normalized.slice(4, end));
      if (raw !== null && raw !== undefined) {
        if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Portable frontmatter must be a YAML mapping');
        frontmatter = raw as Record<string, unknown>;
      }
      markdown = afterClose.replace(/^\n+/, '');
    }
    return { frontmatter, body: markdown.trimEnd() };
  }

  serialize(document: PortableMarkdownDocument): string {
    const entries = Object.entries(document.frontmatter).filter(([, value]) => value !== undefined);
    const frontmatter = entries.length ? `---\n${stringify(Object.fromEntries(entries), { lineWidth: 0, sortMapEntries: true }).trimEnd()}\n---\n` : '';
    const body = document.body.replaceAll('\r\n', '\n').trim();
    if (!frontmatter) return body ? `${body}\n` : '';
    return body ? `${frontmatter}\n${body}\n` : frontmatter;
  }
}
