import { lstat, readdir } from 'node:fs/promises';
import { z } from 'zod';

export const ProjectSubprojectSchema = z
  .object({
    path: z.string().trim().min(1).max(512),
    name: z.string().trim().min(1).max(100).optional(),
  })
  .passthrough();

export type ProjectSubproject = z.infer<typeof ProjectSubprojectSchema>;

const DOTAGENTS_PROJECT_MARKERS = new Set([
  'agents',
  'lines',
  'tools',
  'hooks',
  'skills',
  'memories',
  'memory',
  'knowledges',
  'knowledge',
  'commands',
  'templates',
  'triggers',
  'improvements',
  'agents.md',
  'tsconfig.json',
]);

/**
 * Returns true when `<root>` is a non-symlink `.agents` directory containing
 * portable DotAgents artifacts (without requiring any Lilka-specific config.yaml).
 */
export async function hasDotAgentsProjectRoot(root: string): Promise<boolean> {
  const stats = await lstat(root).catch(() => null);
  if (!stats || stats.isSymbolicLink() || !stats.isDirectory()) return false;
  const entries = await readdir(root).catch(() => [] as string[]);
  return entries.some((entry) => DOTAGENTS_PROJECT_MARKERS.has(entry.toLowerCase()));
}
