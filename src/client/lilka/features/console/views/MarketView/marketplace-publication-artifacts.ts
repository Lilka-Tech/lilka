type SkillFile = { path: string; content: string };
type ScriptListing = { name: string; description?: string; args?: Record<string, string> };

/** Package actual files, including script entrypoints and support files. Never mutate the local skill. */
export function buildSkillPublicationContent(sourceFiles: SkillFile[], version: string): { files: SkillFile[]; scripts: ScriptListing[] } {
  if (!sourceFiles.length) throw new Error('A skill selecionada não possui arquivos para publicar.');
  const seen = new Set<string>();
  const files = sourceFiles.map(({ path, content }) => {
    if (
      !path ||
      path.startsWith('/') ||
      path.includes('\\') ||
      path.split('/').some((part) => part === '..' || part === '.' || !part) ||
      /^[a-z]+:/i.test(path)
    ) {
      throw new Error('A skill contém um caminho de arquivo inválido.');
    }
    if (seen.has(path)) throw new Error('A skill contém caminhos de arquivo duplicados.');
    seen.add(path);
    return { path, content };
  });
  const manifest = files.find((file) => file.path === 'manifest.json');
  if (!manifest) return { files, scripts: [] };
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(manifest.content);
  } catch {
    throw new Error('O manifest.json da skill é inválido.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || (parsed.scripts !== undefined && !Array.isArray(parsed.scripts)))
    throw new Error('O manifest.json da skill é inválido.');
  const scripts = (parsed.scripts ?? []) as Array<{
    name?: unknown;
    description?: unknown;
    entrypoint?: unknown;
    arguments?: Array<{ name: string; description?: string }>;
  }>;
  const listings = scripts.map((script) => {
    if (typeof script.name !== 'string' || !script.name.trim() || typeof script.entrypoint !== 'string' || !seen.has(script.entrypoint))
      throw new Error('Um script da skill não possui um arquivo de entrada válido.');
    return {
      name: script.name,
      ...(typeof script.description === 'string' ? { description: script.description } : {}),
      ...(Array.isArray(script.arguments) ? { args: Object.fromEntries(script.arguments.map((arg) => [arg.name, arg.description ?? ''])) } : {}),
    };
  });
  manifest.content = JSON.stringify({ ...parsed, version }, null, 2) + '\n';
  return { files, scripts: listings };
}
