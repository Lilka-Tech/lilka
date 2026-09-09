import { t as uiText } from '@/client/lilka/i18n';

type SkillFile = { path: string; content: string };
type ScriptListing = { name: string; description?: string; args?: Record<string, string> };

/** Package actual files, including script entrypoints and support files. Never mutate the local skill. */
export function buildSkillPublicationContent(sourceFiles: SkillFile[], version: string): { files: SkillFile[]; scripts: ScriptListing[] } {
  if (!sourceFiles.length) throw new Error(uiText('console.the.selected.skill.has.no.files.to.publish.fa0781'));
  const seen = new Set<string>();
  const files = sourceFiles.map(({ path, content }) => {
    if (
      !path ||
      path.startsWith('/') ||
      path.includes('\\') ||
      path.split('/').some((part) => part === '..' || part === '.' || !part) ||
      /^[a-z]+:/i.test(path)
    ) {
      throw new Error(uiText('console.the.skill.contains.an.invalid.file.path.bf1da3'));
    }
    if (seen.has(path)) throw new Error(uiText('console.the.skill.contains.duplicate.file.paths.67ab70'));
    seen.add(path);
    return { path, content };
  });
  const manifest = files.find((file) => file.path === 'manifest.json');
  if (!manifest) return { files, scripts: [] };
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(manifest.content);
  } catch {
    throw new Error(uiText('console.the.skill.s.manifest.json.is.invalid.aeb2cd'));
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || (parsed.scripts !== undefined && !Array.isArray(parsed.scripts)))
    throw new Error(uiText('console.the.skill.s.manifest.json.is.invalid.aeb2cd'));
  const scripts = (parsed.scripts ?? []) as Array<{
    name?: unknown;
    description?: unknown;
    entrypoint?: unknown;
    arguments?: Array<{ name: string; description?: string }>;
  }>;
  const listings = scripts.map((script) => {
    if (typeof script.name !== 'string' || !script.name.trim() || typeof script.entrypoint !== 'string' || !seen.has(script.entrypoint))
      throw new Error(uiText('console.a.skill.script.has.no.valid.entry.file.1c43e4'));
    return {
      name: script.name,
      ...(typeof script.description === 'string' ? { description: script.description } : {}),
      ...(Array.isArray(script.arguments) ? { args: Object.fromEntries(script.arguments.map((arg) => [arg.name, arg.description ?? ''])) } : {}),
    };
  });
  manifest.content = JSON.stringify({ ...parsed, version }, null, 2) + '\n';
  return { files, scripts: listings };
}
