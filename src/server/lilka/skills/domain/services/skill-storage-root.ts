import * as os from 'node:os';
import * as path from 'node:path';
import { resolveLilkaDataDirectory } from '../../../../shared/helpers/lilka-data-directory';

/** Runtime overrides must isolate filesystem skills as well as the database. */
export function resolveSkillStorageRoot(env: NodeJS.ProcessEnv = process.env): string {
  const dataRoot = env.LILKA_DATA_DIR?.trim();
  return dataRoot ? path.join(resolveLilkaDataDirectory(dataRoot), 'skills') : path.join(os.homedir(), '.agents', 'skills');
}

/** Global skills keep their compatible path; project skills are isolated by immutable project id. */
export function skillStorageKey(skill: { name: string; originProjectId?: string | null }): string {
  return skill.originProjectId ? `projects/${skill.originProjectId}/${skill.name}` : skill.name;
}
