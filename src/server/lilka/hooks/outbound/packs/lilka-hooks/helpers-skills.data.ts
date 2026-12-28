export const LILKA_HOOKS_SKILLS_HELPER = `import { access, mkdir, readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseFrontmatter } from './_frontmatter';
import { ensureScopeGitignore, type ResolvedMemoryScope, toSlug, withFileLock, writeFileAtomically } from './_scopes';
import { isSemanticallyDuplicateText } from './_search';

export interface ActiveSkillCatalogEntry {
  readonly name: string;
  readonly description: string;
  readonly scope: string;
  readonly hasScripts: boolean;
  readonly hasEnvExample: boolean;
}

export interface SkillEnvDriftReport {
  readonly skillName: string;
  readonly scopeLabel: string;
  readonly skillDir: string;
  readonly envExamplePath: string;
  readonly envPath: string;
  readonly envFileMissing: boolean;
  readonly missingInEnv: readonly string[];
  readonly extraInEnv: readonly string[];
  readonly gitignoreMissing: boolean;
}

const SKILL_SCRIPT_TOOL_NAMES = new Set(['execute_skill_script', 'run_skill_script', 'execute_skill_catalog_script']);
const SHELL_TOOL_NAMES = new Set(['run_shell', 'run_command', 'shell_exec', 'bash']);
const SHELL_SKILL_SCRIPT_RE = /(?:^|[\\s"'\\/=])(?:\\.agents\\/)?skills\\/([a-z0-9._-]+)\\/scripts\\//i;

async function pathExists(targetPath: string): Promise<boolean> {
  return access(targetPath)
    .then(() => true)
    .catch(() => false);
}

export function parseEnvKeyNames(source: string): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const rawLine of source.replaceAll('\\r\\n', '\\n').split('\\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const cleaned = trimmed.replace(/^export\\s+/, '');
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\\s*=/.exec(cleaned);
    if (!match) continue;
    const key = match[1];
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}

export async function ensureSkillScaffold(
  scope: ResolvedMemoryScope,
  rawName: string,
  options?: {
    description?: string;
    content?: string;
    replaces?: string;
    globs?: readonly string[];
    triggers?: readonly string[];
    envVars?: readonly string[];
  },
): Promise<{ skillDir: string; skillMdPath: string }> {
  const slug = toSlug(rawName, 48) || 'learned-skill';
  const skillDir = join(scope.skillsRoot, slug);
  const skillMdPath = join(skillDir, 'SKILL.md');
  const scenariosDir = join(skillDir, 'scenarios');
  const scriptsDir = join(skillDir, 'scripts');
  const envExamplePath = join(skillDir, '.env.example');

  await Promise.all([
    mkdir(scenariosDir, { recursive: true }),
    mkdir(scriptsDir, { recursive: true }),
  ]);
  await ensureScopeGitignore(scope.agentsRoot);

  const envVars = (options?.envVars ?? []).filter((key) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key));
  const envExampleExists = await pathExists(envExamplePath);
  if (!envExampleExists || envVars.length > 0) {
    await withFileLock(envExamplePath, async () => {
      const current = await readFile(envExamplePath, 'utf8').catch(() => '');
      const existingKeys = new Set(parseEnvKeyNames(current));
      const missingKeys = envVars.filter((key) => !existingKeys.has(key));
      if (!envExampleExists && missingKeys.length === 0) {
        await writeFileAtomically(envExamplePath, '# Declare required environment variables for this skill (never commit .env)\\n');
        return;
      }
      if (missingKeys.length > 0) {
        const base = current.trimEnd();
        const additions = missingKeys.map((key) => \`\${key}=\`).join('\\n');
        const next = base ? \`\${base}\\n\${additions}\\n\` : \`\${additions}\\n\`;
        await writeFileAtomically(envExamplePath, next);
      }
    });
  }

  const content = (options?.content ?? options?.description ?? '').trim();
  await withFileLock(skillMdPath, async () => {
    const existing = await readFile(skillMdPath, 'utf8').catch(() => null);
    if (existing === null) {
      const description = (options?.description || content || \`Skill \${slug}\`).slice(0, 160);
      const globs = options?.globs?.length ? JSON.stringify(options.globs) : '[]';
      const triggers = options?.triggers?.length ? JSON.stringify(options.triggers) : '[]';
      const doc = [
        '---',
        \`name: \${slug}\`,
        \`description: \${JSON.stringify(description)}\`,
        \`globs: \${globs}\`,
        \`triggers: \${triggers}\`,
        'requires: []',
        '---',
        '',
        \`# Skill: \${slug}\`,
        '',
        '## Como Avaliar',
        \`- Verificar aplicabilidade quando: \${content || description}\`,
        '',
        '## Como Fazer',
        \`- \${content || 'Seguir os cenários em scenarios/ e scripts em scripts/.'}\`,
        '',
        '## Validações',
        '- Confirmar o comportamento esperado com verificação direcionada.',
        '',
        '## Gotchas',
        ...(content ? [\`- \${content}\`] : ['- Registrar armadilhas descobertas em execução.']),
        '',
      ].join('\\n');
      await mkdir(dirname(skillMdPath), { recursive: true });
      await writeFileAtomically(skillMdPath, doc);
      return;
    }

    if (!content) return;
    const lines = existing.replaceAll('\\r\\n', '\\n').split('\\n');
    const filtered = options?.replaces
      ? lines.filter((line) => !line.toLowerCase().includes(options.replaces!.toLowerCase()))
      : lines;
    if (filtered.some((line) => isSemanticallyDuplicateText(content, line))) {
      if (filtered.length !== lines.length) {
        await writeFileAtomically(skillMdPath, \`\${filtered.join('\\n').trimEnd()}\\n\`);
      }
      return;
    }
    const headingIndex = filtered.findIndex((line) => line.trim() === '## Gotchas');
    if (headingIndex >= 0) {
      filtered.splice(headingIndex + 1, 0, \`- \${content}\`);
    } else {
      filtered.push('', '## Gotchas', \`- \${content}\`);
    }
    await writeFileAtomically(skillMdPath, \`\${filtered.join('\\n').trimEnd()}\\n\`);
  });

  return { skillDir, skillMdPath };
}

export async function collectActiveSkillCatalog(scopes: readonly ResolvedMemoryScope[]): Promise<ActiveSkillCatalogEntry[]> {
  const catalog: ActiveSkillCatalogEntry[] = [];
  const seen = new Set<string>();
  for (const scope of scopes) {
    const entries = await readdir(scope.skillsRoot, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || seen.has(entry.name)) continue;
      const skillDir = join(scope.skillsRoot, entry.name);
      const raw = await readFile(join(skillDir, 'SKILL.md'), 'utf8').catch(() => null);
      if (!raw) continue;
      const parsed = parseFrontmatter(raw);
      seen.add(entry.name);
      const [hasScripts, hasEnvExample] = await Promise.all([
        pathExists(join(skillDir, 'scripts')),
        pathExists(join(skillDir, '.env.example')),
      ]);
      catalog.push({
        name: parsed.name || entry.name,
        description: parsed.description || 'Skill ativa no escopo.',
        scope: scope.label,
        hasScripts,
        hasEnvExample,
      });
    }
  }
  return catalog;
}

function extractSkillSlugFromInvocation(toolName: string, toolInput: Record<string, unknown> | undefined): string | null {
  if (!toolInput) return null;
  if (SKILL_SCRIPT_TOOL_NAMES.has(toolName)) {
    for (const key of ['skillName', 'skill', 'slug', 'ref', 'skillId', 'name']) {
      const raw = toolInput[key];
      if (typeof raw !== 'string' || !raw.trim()) continue;
      const stripped = raw.includes(':') ? raw.split(':').at(-1) ?? raw : raw;
      const slug = toSlug(stripped, 64);
      if (slug) return slug;
    }
    return null;
  }
  if (SHELL_TOOL_NAMES.has(toolName)) {
    const command = ['command', 'cmd', 'script']
      .map((key) => toolInput[key])
      .find((value): value is string => typeof value === 'string' && value.trim().length > 0);
    if (!command) return null;
    const match = SHELL_SKILL_SCRIPT_RE.exec(command.replaceAll('\\\\', '/'));
    return match?.[1] ?? null;
  }
  return null;
}

async function isEnvGitignored(agentsRoot: string): Promise<boolean> {
  const raw = await readFile(join(agentsRoot, '.gitignore'), 'utf8').catch(() => '');
  if (!raw) return false;
  const lines = raw
    .replaceAll('\\r\\n', '\\n')
    .split('\\n')
    .map((line) => line.trim());
  return lines.includes('.env') || lines.includes('skills/*/.env') || lines.includes('**/.env');
}

export async function inspectSkillEnvDrift(
  scopes: readonly ResolvedMemoryScope[],
  toolName: string,
  toolInput: Record<string, unknown> | undefined,
): Promise<SkillEnvDriftReport | null> {
  const skillSlug = extractSkillSlugFromInvocation(toolName, toolInput);
  if (!skillSlug) return null;

  for (const scope of scopes) {
    const skillDir = join(scope.skillsRoot, skillSlug);
    if (!(await pathExists(skillDir))) continue;
    const envExamplePath = join(skillDir, '.env.example');
    const envPath = join(skillDir, '.env');
    const exampleSource = await readFile(envExamplePath, 'utf8').catch(() => null);
    if (exampleSource === null) return null;

    const requiredKeys = parseEnvKeyNames(exampleSource);
    const envSource = await readFile(envPath, 'utf8').catch(() => null);
    const envFileMissing = envSource === null && requiredKeys.length > 0;
    const presentKeys = new Set(envSource ? parseEnvKeyNames(envSource) : []);
    const requiredSet = new Set(requiredKeys);

    const missingInEnv = requiredKeys.filter((key) => !presentKeys.has(key));
    const extraInEnv = [...presentKeys].filter((key) => !requiredSet.has(key));
    const gitignoreMissing = envSource !== null && !(await isEnvGitignored(scope.agentsRoot));

    if (!envFileMissing && missingInEnv.length === 0 && extraInEnv.length === 0 && !gitignoreMissing) {
      return null;
    }

    return {
      skillName: skillSlug,
      scopeLabel: scope.label,
      skillDir,
      envExamplePath,
      envPath,
      envFileMissing,
      missingInEnv,
      extraInEnv,
      gitignoreMissing,
    };
  }

  return null;
}
`;
