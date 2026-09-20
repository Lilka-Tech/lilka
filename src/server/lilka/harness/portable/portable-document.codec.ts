const CONFIG_START = '```lilka-config';
const CONFIG_END = '```';
const NAMESPACED_KEY = /^[a-z][a-z0-9-]*:[A-Za-z0-9._-]+$/;
const SIMPLE_KEY = /^[A-Za-z][A-Za-z0-9_-]*$/;

export interface PortableMarkdownDocument<T = unknown> {
  frontmatter: Record<string, string | number | boolean | null>;
  body: string;
  config?: T;
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, stable(item)]),
    );
  return value;
}

function scalar(value: string): string | number | boolean | null {
  if (value === 'null') return null;
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) return Number(value);
  if (value.startsWith('"')) return JSON.parse(value) as string;
  return value;
}

export class PortableDocumentCodec {
  parse<T = unknown>(source: string): PortableMarkdownDocument<T> {
    const normalized = source.replaceAll('\r\n', '\n');
    const frontmatter: PortableMarkdownDocument['frontmatter'] = {};
    let markdown = normalized;
    if (normalized.startsWith('---\n')) {
      const end = normalized.indexOf('\n---\n', 4);
      if (end < 0) throw new Error('Unterminated portable frontmatter');
      for (const line of normalized.slice(4, end).split('\n')) {
        if (!line.trim()) continue;
        const separator = line.indexOf(': ');
        if (separator < 1) throw new Error(`Invalid frontmatter field: ${line}`);
        const key = line.slice(0, separator).trim();
        if (!SIMPLE_KEY.test(key) && !NAMESPACED_KEY.test(key)) throw new Error(`Invalid frontmatter key: ${key}`);
        if (Object.hasOwn(frontmatter, key)) throw new Error(`Duplicate frontmatter field: ${key}`);
        frontmatter[key] = scalar(line.slice(separator + 1).trim());
      }
      markdown = normalized.slice(end + 5);
    }
    const start = markdown.indexOf(CONFIG_START);
    if (start < 0) return { frontmatter, body: markdown.trimEnd() };
    if (markdown.indexOf(CONFIG_START, start + CONFIG_START.length) >= 0) throw new Error('Duplicate lilka-config section');
    const jsonStart = markdown.indexOf('\n', start);
    const end = markdown.indexOf(`\n${CONFIG_END}`, jsonStart);
    if (jsonStart < 0 || end < 0) throw new Error('Unterminated lilka-config section');
    const config = JSON.parse(markdown.slice(jsonStart + 1, end)) as T;
    const before = markdown.slice(0, start).trimEnd();
    const after = markdown.slice(end + CONFIG_END.length + 1).trim();
    return { frontmatter, body: [before, after].filter(Boolean).join('\n\n'), config };
  }

  serialize<T>(document: PortableMarkdownDocument<T>): string {
    const fields = Object.entries(document.frontmatter).sort(([left], [right]) => left.localeCompare(right));
    const frontmatter = fields.length
      ? `---\n${fields.map(([key, value]) => `${key}: ${typeof value === 'string' ? JSON.stringify(value) : String(value)}`).join('\n')}\n---\n\n`
      : '';
    const body = document.body.replaceAll('\r\n', '\n').trim();
    const config = document.config === undefined ? '' : `${CONFIG_START}\n${JSON.stringify(stable(document.config), null, 2)}\n${CONFIG_END}`;
    return `${frontmatter}${[body, config].filter(Boolean).join('\n\n')}\n`;
  }
}
