import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { DOTAGENTS_LAYOUT } from './dotagents-slug';
import { parseYamlObject } from './dotagents-yaml.codec';

export const ProjectSubprojectSchema = z
  .object({
    path: z.string().trim().min(1).max(512),
    name: z.string().trim().min(1).max(100).optional(),
  })
  .passthrough();

export type ProjectSubproject = z.infer<typeof ProjectSubprojectSchema>;

/** Reads the registered subprojects from `<root>/config.yaml` without requiring the projects module. */
export async function readProjectSubprojects(scopeRoot: string): Promise<ProjectSubproject[]> {
  const source = await readFile(join(scopeRoot, DOTAGENTS_LAYOUT.configFile), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!source?.trim()) return [];
  const parsed = parseYamlObject(source) ?? {};
  return z.array(ProjectSubprojectSchema).max(256).catch([]).parse(parsed.subprojects);
}
