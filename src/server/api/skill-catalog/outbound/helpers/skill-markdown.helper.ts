export function extractFrontmatterField(markdown: string, field: string): string | null {
  const match = markdown.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return null;
  const line = match[1].split('\n').find((item) => item.toLowerCase().startsWith(`${field.toLowerCase()}:`));
  if (!line) return null;
  return (
    line
      .slice(line.indexOf(':') + 1)
      .trim()
      .replace(/^["']|["']$/g, '') || null
  );
}

export function inferNameAndDescriptionFromSkillMd(content: string, fallbackId: string): { name: string; description: string } {
  const titleMatch = content.match(/^#\s+(.+)$/m);
  const frontmatterName = extractFrontmatterField(content, 'name');
  const frontmatterDescription = extractFrontmatterField(content, 'description');
  const inlineDescription = content.match(/^description:\s*(.+)$/im)?.[1]?.trim();
  const fallbackName = fallbackId.split('/').pop()?.replace(/-/g, ' ') ?? fallbackId;

  return {
    name: frontmatterName || titleMatch?.[1]?.trim() || fallbackName,
    description: frontmatterDescription || inlineDescription || `Skill from ${fallbackId}`,
  };
}

export function looksLikeSkillMarkdown(content: string): boolean {
  const trimmed = content.trim();
  if (!trimmed) return false;
  return trimmed.startsWith('---') || trimmed.startsWith('#') || /^name:\s+/im.test(trimmed);
}
