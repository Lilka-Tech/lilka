import { createHash } from 'node:crypto';
import { makeSkillsData, type SkillFixture } from './skills-data';

/** Include the normal mandatory manifest in volume counts; API creation otherwise adds one extra file per skill. */
export function makeStartupSkillsData(
  options: Omit<NonNullable<Parameters<typeof makeSkillsData>[0]>, 'profile'> & {
    profile?: 'small' | 'representative' | 'large';
    largeMultiplier?: number;
  } = {},
) {
  const { profile = 'small', largeMultiplier = 2, ...rest } = options;
  if (!Number.isSafeInteger(largeMultiplier) || largeMultiplier < 2 || largeMultiplier > 4) throw Error('STARTUP_LARGE_MULTIPLIER_INVALID');
  const original = makeSkillsData(
    profile === 'large'
      ? {
          ...rest,
          profile: 'representative',
          skillCount: 1028 * largeMultiplier,
          totalFiles: 8056 * largeMultiplier,
          contentCharacters: 45119058 * largeMultiplier,
        }
      : { ...rest, profile },
  );
  const skills: SkillFixture[] = original.skills.map((skill) => {
    if (skill.files.length < 2) throw Error('STARTUP_SKILL_FIXTURE_NEEDS_MANIFEST_SLOT');
    const files = skill.files.map((file) => ({ ...file }));
    const last = files.at(-1)!;
    const manifest = JSON.stringify({ name: skill.name, description: skill.description, scripts: [] });
    if (manifest.length > last.content.length) throw Error('STARTUP_SKILL_MANIFEST_SIZE');
    files[files.length - 1] = { ...last, path: 'manifest.json', content: manifest + ' '.repeat(last.content.length - manifest.length) };
    return { ...skill, files };
  });
  const hash = createHash('sha256');
  let contentBytes = 0,
    contentCharacters = 0,
    totalFiles = 0;
  for (const skill of skills) {
    hash.update(JSON.stringify({ id: skill.id, name: skill.name, description: skill.description }));
    for (const file of skill.files) {
      hash.update(JSON.stringify(file));
      contentBytes += Buffer.byteLength(file.content);
      contentCharacters += file.content.length;
      totalFiles++;
    }
  }
  return {
    skills,
    manifest: {
      ...original.manifest,
      profile,
      largeMultiplier: profile === 'large' ? largeMultiplier : null,
      kind: 'startup-skills-with-counted-manifests',
      sha256: hash.digest('hex'),
      totalFiles,
      contentBytes,
      contentCharacters,
    },
  };
}
