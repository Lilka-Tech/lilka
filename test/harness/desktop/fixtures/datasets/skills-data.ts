import { createHash } from 'node:crypto';

export interface SkillFixture {
  id: string;
  name: string;
  description: string;
  files: Array<{ id: string; path: string; content: string }>;
}
export const SKILL_PROFILES = {
  small: { skillCount: 10, totalFiles: 100, contentCharacters: 64_000 },
  representative: { skillCount: 1_028, totalFiles: 8_056, contentCharacters: 45_119_058 },
} as const;
function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
export function fixtureUuid(key: string): string {
  const digest = hash(key);
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

/** Pure, ASCII-content dataset; representative counts mirror volume, never personal content. */
export function makeSkillsData(
  options: { seed?: string; profile?: keyof typeof SKILL_PROFILES; skillCount?: number; totalFiles?: number; contentCharacters?: number } = {},
) {
  const profile = SKILL_PROFILES[options.profile ?? 'small'];
  const seed = options.seed ?? 'desktop-skills-v1';
  const skillCount = options.skillCount ?? profile.skillCount;
  const totalFiles = options.totalFiles ?? profile.totalFiles;
  const contentCharacters = options.contentCharacters ?? profile.contentCharacters;
  if (![skillCount, totalFiles, contentCharacters].every(Number.isSafeInteger) || skillCount < 1 || totalFiles < skillCount || contentCharacters < totalFiles)
    throw new Error('SKILL_FIXTURE_INVALID_SIZE');
  const skills: SkillFixture[] = [];
  let ordinal = 0;
  for (let skill = 0; skill < skillCount; skill++) {
    const name = `fixture-${hash(seed).slice(0, 8)}-${String(skill).padStart(5, '0')}`;
    const count = Math.floor(totalFiles / skillCount) + (skill < totalFiles % skillCount ? 1 : 0);
    const files = [] as SkillFixture['files'];
    for (let file = 0; file < count; file++, ordinal++) {
      const prefix =
        file === 0
          ? `---\nname: ${name}\ndescription: Deterministic local fixture package ${skill}.\n---\n\n# ${name}\n`
          : `# Fixture reference ${skill}/${file}\n`;
      const size = Math.floor(contentCharacters / totalFiles) + (ordinal < contentCharacters % totalFiles ? 1 : 0);
      if (size < prefix.length) throw new Error('SKILL_FIXTURE_CONTENT_BUDGET_TOO_SMALL');
      const pattern = `${hash(`${seed}:${skill}:${file}`)}\n`;
      const content = prefix + pattern.repeat(Math.ceil((size - prefix.length) / pattern.length)).slice(0, size - prefix.length);
      files.push({ id: fixtureUuid(`${seed}:file:${ordinal}`), path: file === 0 ? 'SKILL.md' : `references/note-${file}.md`, content });
    }
    skills.push({ id: fixtureUuid(`${seed}:skill:${skill}`), name, description: `Deterministic local fixture package ${skill}.`, files });
  }
  const manifestHash = createHash('sha256');
  let contentBytes = 0;
  for (const skill of skills) {
    manifestHash.update(JSON.stringify({ id: skill.id, name: skill.name, description: skill.description }));
    for (const file of skill.files) {
      manifestHash.update(JSON.stringify(file));
      contentBytes += Buffer.byteLength(file.content);
    }
  }
  return { skills, manifest: { version: 1, seed, skillCount, totalFiles, contentCharacters, contentBytes, sha256: manifestHash.digest('hex') } };
}
