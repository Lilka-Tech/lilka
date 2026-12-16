import { parse, stringify } from 'yaml';
import { z } from 'zod';

const FRONTMATTER = /^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/;

export type PortableMarkdown<T> = { attributes: T; body: string };

export function parsePortableMarkdown<T>(source: string, schema: z.ZodType<T>): PortableMarkdown<T> {
  const normalized = source.replaceAll('\r\n', '\n');
  const match = FRONTMATTER.exec(normalized);
  if (!match) throw new Error('Portable Markdown requires YAML frontmatter');
  const raw = parse(match[1]);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Portable Markdown frontmatter must be an object');
  return { attributes: schema.parse(raw), body: match[2].replace(/^\n+/, '').replace(/\s+$/, '') };
}

export function serializePortableMarkdown(attributes: Record<string, unknown>, body: string): string {
  const header = stringify(attributes, { lineWidth: 0, sortMapEntries: true }).trimEnd();
  const trimmedBody = body.replaceAll('\r\n', '\n').trim();
  return trimmedBody ? `---\n${header}\n---\n\n${trimmedBody}\n` : `---\n${header}\n---\n`;
}
