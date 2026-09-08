import { realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import { isCurrentHistoryDocumentPath } from '@/server/shared/helpers/history-document-path';
import type { ProjectHistoryRule } from '../history.types';
import { attributeHistoryProject } from './history-policy';

export async function verifiedHistoryFolder(folder: string, projectRoot: string | null | undefined): Promise<boolean> {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
  if (!projectRoot || !isAbsolute(projectRoot) || !isAbsolute(folder) || /[\u0000-\u001f\u007f]/.test(folder)) return false;
  try {
    const root = await realpath(projectRoot),
      canonical = await realpath(folder);
    const suffix = relative(root, canonical);
    return (
      canonical === folder &&
      (await stat(root)).isDirectory() &&
      (await stat(canonical)).isDirectory() &&
      (suffix === '' || (suffix !== '..' && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix)))
    );
  } catch {
    return false;
  }
}

/** Resolve all conflicts before validating the chosen scope. Never drop an
 * invalid competing rule to manufacture an unambiguous project assignment. */
export async function attributeCurrentHistoryProject(
  event: { appId?: string; url?: string; canonicalPath?: string },
  rules: readonly ProjectHistoryRule[],
  project: (id: string) => Promise<{ localFolderPath?: string | null }>,
) {
  const result = attributeHistoryProject(event, rules);
  if (!result.projectId) return result;
  const matchedFolders = rules.filter(
    (rule) => rule.kind === 'folder' && rule.authorized && attributeHistoryProject(event, [rule]).projectId === result.projectId,
  );
  if (!matchedFolders.length) return result;
  if (!event.canonicalPath || !(await isCurrentHistoryDocumentPath(event.canonicalPath))) return { projectId: null, ambiguous: false };
  const current = await project(result.projectId);
  for (const rule of matchedFolders) if (!(await verifiedHistoryFolder(rule.value, current.localFolderPath))) return { projectId: null, ambiguous: false };
  return result;
}
