import { createHash } from 'node:crypto';
import { z } from 'zod';
import { SkillFilePathPolicy } from './skill-file-path.policy';
import { parseSkillFrontmatter } from './skill-frontmatter';

export type SkillPackageFile = { path: string; content: string };
export const skillPackageVersion = (skill: { name: string; description: string }, files: SkillPackageFile[]) =>
  createHash('sha256')
    .update(
      JSON.stringify({
        name: skill.name,
        description: skill.description,
        files: files.map(({ path, content }) => ({ path, content })).sort((a, b) => a.path.localeCompare(b.path)),
      }),
    )
    .digest('hex');

export const SkillFilePatchSchema = z
  .object({
    path: z.string(),
    before: z.string().nullable(),
    after: z.string(),
  })
  .strict();
export const SkillLearningConditionsSchema = z
  .object({
    version: z.literal(1),
    enabled: z.boolean().default(true),
    domain: z.string().trim().min(1).max(300),
    triggers: z.array(z.string().trim().min(2).max(200)).min(1).max(30),
    excludes: z.array(z.string().trim().min(2).max(200)).max(30).default([]),
    priority: z.number().int().min(0).max(100).default(0),
  })
  .strict();
export type SkillLearningConditions = z.infer<typeof SkillLearningConditionsSchema>;

/** Exact anchored patches; omitted files remain intact. No fuzzy patches or deletion. */
export function applySkillFilePatches(files: SkillPackageFile[], value: unknown): SkillPackageFile[] {
  const patches = z.array(SkillFilePatchSchema).min(1).max(100).parse(value);
  const next = new Map(files.map((file) => [file.path, file.content]));
  const seen = new Set<string>();
  for (const patch of patches) {
    SkillFilePathPolicy.assertSkillFilePath(patch.path);
    const key = patch.path.toLowerCase();
    if (seen.has(key)) throw new Error('Duplicate skill patch path');
    seen.add(key);
    if ((next.get(patch.path) ?? null) !== patch.before) throw new Error('Skill patch base changed');
    next.set(patch.path, patch.after);
  }
  return [...next].map(([path, content]) => ({ path, content }));
}

/** Learned packages have an explicit execution contract, independent of memory claims. */
export function validateLearningSkillPackage(files: SkillPackageFile[]) {
  if (files.length > 100 || files.reduce((total, file) => total + Buffer.byteLength(file.content), 0) > 2_000_000)
    throw new Error('Learned skill package budget exceeded');
  const paths = new Set<string>();
  for (const file of files) {
    SkillFilePathPolicy.assertSkillFilePath(file.path);
    if (Buffer.byteLength(file.content) > 128000 || file.content.includes('\0')) throw new Error('Learned skill file budget or encoding invalid');
    if (paths.has(file.path.toLowerCase())) throw new Error('Duplicate learned skill file path');
    paths.add(file.path.toLowerCase());
  }
  const manifest = files.find((file) => file.path === 'manifest.json');
  const markdown = files.find((file) => file.path === 'SKILL.md');
  if (!manifest || !markdown?.content.trim()) throw new Error('Learned skill requires SKILL.md and manifest.json');
  const header = parseSkillFrontmatter(markdown.content);
  if (!header.name?.trim() || !header.description?.trim()) throw new Error('Learned SKILL.md requires Harness-compatible name and description frontmatter');
  const value = JSON.parse(manifest.content);
  const conditions = SkillLearningConditionsSchema.parse(value.learning);
  const scripts = z
    .array(
      z
        .object({
          name: z.string().min(1),
          description: z.string(),
          entrypoint: z.string(),
          arguments: z.array(
            z.object({
              name: z.string().min(1),
              type: z.string(),
              required: z.boolean(),
              description: z.string(),
            }),
          ),
          outputs: z.array(z.string().min(1)).min(1),
          effects: z.array(z.enum(['read-local', 'write-local', 'network'])).min(1),
          dependencies: z.array(z.string().min(1)),
        })
        .passthrough(),
    )
    .parse(value.scripts ?? []);
  const scriptNames = new Set<string>();
  for (const script of scripts) {
    if (scriptNames.has(script.name.toLowerCase())) throw new Error('Duplicate learned script name');
    scriptNames.add(script.name.toLowerCase());
    SkillFilePathPolicy.assertSkillFilePath(script.entrypoint);
    if (!files.some((file) => file.path === script.entrypoint)) throw new Error('Learned script entrypoint missing');
    if (!markdown.content.includes(script.name)) throw new Error('Script must be referenced by the procedure');
  }
  return { conditions, scripts };
}

export function readSkillLearningConditions(files: Array<{ path: string; content?: string | null }>): SkillLearningConditions | null {
  const manifest = files.find((file) => file.path === 'manifest.json');
  if (!manifest?.content) return null;
  const value = JSON.parse(manifest.content);
  return value.learning === undefined ? null : SkillLearningConditionsSchema.parse(value.learning);
}
