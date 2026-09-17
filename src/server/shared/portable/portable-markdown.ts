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
  return `---\n${header}\n---\n\n${body.trim()}\n`;
}

export function extractTypedJsonSection(source: string, language: string): unknown {
  const escaped = language.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = [...source.matchAll(new RegExp('```json ' + escaped + '\\n([\\s\\S]*?)\\n```', 'g'))];
  if (matches.length !== 1) throw new Error(`Expected exactly one ${language} section`);
  return JSON.parse(matches[0][1]);
}

export function typedJsonSection(language: string, value: unknown): string {
  return `\`\`\`json ${language}\n${JSON.stringify(value, null, 2)}\n\`\`\``;
}
