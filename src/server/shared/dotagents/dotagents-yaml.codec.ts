import { Document, isMap, parseDocument, stringify } from 'yaml';

export interface ParsedFrontmatterDocument {
  frontmatter: Record<string, unknown>;
  rawFrontmatter: string | null;
  body: string;
}

export interface SerializeYamlOptions {
  /** Existing YAML text to preserve comments and unknown third-party keys on round-trip. */
  existingSource?: string | null;
  /** Keys owned by the schema; omitted keys from `data` are deleted while unowned keys are preserved. */
  managedKeys?: readonly string[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => deepEqual(item, right[index]));
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    return leftKeys.length === rightKeys.length && leftKeys.every((key) => Object.hasOwn(right, key) && deepEqual(left[key], right[key]));
  }
  return false;
}

/**
 * Recursively strips keys that match their default value, `undefined`, or `null` when default is `null`/absent.
 * Guarantees Omit-on-Default serialization so simple files stay concise while complex configs stay 100% lossless.
 */
export function omitDefaults<T extends Record<string, unknown>>(value: T, defaults: Record<string, unknown> = {}): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue;
    const defaultValue = defaults[key];
    if (item === null && (defaultValue === null || defaultValue === undefined)) continue;
    if (defaultValue !== undefined && deepEqual(item, defaultValue)) continue;

    if (isPlainObject(item)) {
      const nestedDefaults = isPlainObject(defaultValue) ? defaultValue : {};
      const pruned = omitDefaults(item, nestedDefaults);
      if (Object.keys(pruned).length === 0 && (defaultValue === undefined || (isPlainObject(defaultValue) && Object.keys(defaultValue).length === 0))) {
        continue;
      }
      result[key] = pruned;
      continue;
    }

    if (Array.isArray(item) && item.length === 0 && (defaultValue === undefined || (Array.isArray(defaultValue) && defaultValue.length === 0))) {
      continue;
    }

    result[key] = item;
  }
  return result;
}

export function parseYamlObject(source: string): Record<string, unknown> {
  const normalized = source.replaceAll('\r\n', '\n').trim();
  if (!normalized) return {};
  const doc = parseDocument(normalized, { uniqueKeys: true });
  if (doc.errors.length > 0) {
    throw new Error(`Invalid YAML document: ${doc.errors[0]?.message ?? 'unknown syntax error'}`);
  }
  const value = doc.toJS();
  if (value === null || value === undefined) return {};
  if (!isPlainObject(value)) {
    throw new Error('YAML document root must be a mapping object');
  }
  return value;
}

export function serializeYamlObject(data: Record<string, unknown>, options: SerializeYamlOptions = {}): string {
  const stringifyOptions = {
    lineWidth: 120,
    minContentWidth: 40,
    indent: 2,
  };

  if (options.existingSource?.trim()) {
    const doc = parseDocument(options.existingSource.replaceAll('\r\n', '\n'));
    if (doc.errors.length === 0 && isMap(doc.contents)) {
      const managed = new Set(options.managedKeys ?? Object.keys(data));
      for (const key of managed) {
        if (!Object.hasOwn(data, key) || data[key] === undefined) {
          doc.delete(key);
        }
      }
      for (const [key, value] of Object.entries(data)) {
        if (value === undefined) continue;
        doc.set(key, doc.createNode(value));
      }
      return `${doc.toString(stringifyOptions).trimEnd()}\n`;
    }
  }

  const doc = new Document(data);
  return `${stringify(doc, stringifyOptions).trimEnd()}\n`;
}

export function parseFrontmatterMarkdown(source: string): ParsedFrontmatterDocument {
  const normalized = source.replaceAll('\r\n', '\n');
  if (!normalized.startsWith('---\n') && normalized !== '---') {
    return {
      frontmatter: {},
      rawFrontmatter: null,
      body: normalized.trim(),
    };
  }

  const closingMatch = normalized.slice(4).match(/^(.*?)\n---(?:\n|$)/s);
  if (!closingMatch) {
    // Handle empty frontmatter `---\n---`
    if (normalized.startsWith('---\n---')) {
      const rest = normalized.slice(7).replace(/^\n/, '');
      return { frontmatter: {}, rawFrontmatter: '', body: rest.trim() };
    }
    throw new Error('Unterminated YAML frontmatter block');
  }

  const rawFrontmatter = closingMatch[1] ?? '';
  const bodyStart = 4 + closingMatch[0].length;
  const body = normalized.slice(bodyStart).replace(/^\n+/, '').trimEnd();
  const frontmatter = parseYamlObject(rawFrontmatter);

  return {
    frontmatter,
    rawFrontmatter,
    body,
  };
}

export function serializeFrontmatterMarkdown(frontmatter: Record<string, unknown>, body: string, options: SerializeYamlOptions = {}): string {
  let existingFrontmatter: string | null = null;
  if (options.existingSource) {
    try {
      existingFrontmatter = parseFrontmatterMarkdown(options.existingSource).rawFrontmatter;
    } catch {
      existingFrontmatter = null;
    }
  }

  const yamlBlock = serializeYamlObject(frontmatter, {
    existingSource: existingFrontmatter,
    managedKeys: options.managedKeys,
  }).trimEnd();

  const normalizedBody = body.replaceAll('\r\n', '\n').trim();
  const header = yamlBlock && yamlBlock !== '{}' ? `---\n${yamlBlock}\n---` : '---\n---';

  if (!normalizedBody) {
    return `${header}\n`;
  }
  return `${header}\n\n${normalizedBody}\n`;
}

export function parseNdjson<T = unknown>(source: string): Array<{ lineNumber: number; value: T }> {
  const normalized = source.replaceAll('\r\n', '\n');
  const lines = normalized.split('\n');
  const parsed: Array<{ lineNumber: number; value: T }> = [];
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index]?.trim();
    if (!raw) continue;
    try {
      parsed.push({ lineNumber: index + 1, value: JSON.parse(raw) as T });
    } catch (error) {
      throw new Error(`Invalid NDJSON at line ${index + 1}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return parsed;
}

export function serializeNdjsonLine(record: unknown): string {
  return `${JSON.stringify(record)}\n`;
}
