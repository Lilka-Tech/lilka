import * as path from 'node:path';
import { resolveDotAgentsUserRoot } from '../../../../shared/helpers/dotagents-home.helper';
import { resolveLilkaDataDirectory } from '../../../../shared/helpers/lilka-data-directory';

/**
 * Global skills live in the portable DotAgents home (`~/.agents/skills`), never
 * inside `~/.config/lilkatech/lilka*`. Automated tests isolate via `LILKA_AGENTS_HOME`
 * (or legacy `LILKA_DATA_DIR` test overrides) so they never touch the user's `~/.agents`.
 */
export function resolveSkillStorageRoot(env: NodeJS.ProcessEnv = process.env): string {
  const agentsHome = env.LILKA_AGENTS_HOME?.trim();
  if (agentsHome) {
    if (!path.isAbsolute(agentsHome)) throw new Error('LILKA_AGENTS_HOME must be an absolute path');
    return path.join(resolveDotAgentsUserRoot(env), 'skills');
  }
  if (env.NODE_ENV === 'test') {
    const dataRoot = env.LILKA_DATA_DIR?.trim();
    if (dataRoot) return path.join(resolveLilkaDataDirectory(dataRoot), 'skills');
    throw new Error('SKILL_STORAGE_ROOT_REQUIRES_LILKA_AGENTS_HOME_IN_TEST');
  }
  return path.join(resolveDotAgentsUserRoot(env), 'skills');
}

/** Global skills keep their compatible path; project skills are isolated by immutable project id. */
export function skillStorageKey(skill: { name: string; originProjectId?: string | null }): string {
  return skill.originProjectId ? `projects/${skill.originProjectId}/${skill.name}` : skill.name;
}
