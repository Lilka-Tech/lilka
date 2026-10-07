export interface FrontmatterResult {
  body: string;
  name?: string;
  description?: string;
}

export function parseSkillFrontmatter(raw: string): FrontmatterResult {
  const match = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (!match) return { body: raw };

  const frontmatter = match[1];
  const body = match[2].trim();

  return {
    body,
    name: extractField(frontmatter, 'name'),
    description: extractField(frontmatter, 'description'),
  };
}

function extractField(frontmatter: string, field: string): string | undefined {
  const lines = frontmatter.split('\n');
  const headerRe = new RegExp(`^${field}:\\s*(.*)$`, 'i');
  const headerIdx = lines.findIndex((line) => headerRe.test(line));
  if (headerIdx === -1) return undefined;

  const header = (lines[headerIdx].match(headerRe)?.[1] ?? '').trim();
  const blockMarker = header === '>' || header === '|' ? header : null;

  if (!blockMarker) {
    return header.replace(/^["'](.*)["']$/, '$1') || undefined;
  }

  const collected: string[] = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line === '' || /^\s/.test(line)) {
      collected.push(line.trim());
    } else {
      break;
    }
  }
  const joined = blockMarker === '>' ? collected.filter(Boolean).join(' ') : collected.join('\n');
  return joined.trim() || undefined;
}
