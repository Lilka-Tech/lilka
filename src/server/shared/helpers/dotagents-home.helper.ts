import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/** User-level DotAgents home. `LILKA_AGENTS_HOME` isolates tests and portable installs. */
export function resolveDotAgentsUserRoot(env: NodeJS.ProcessEnv = process.env): string {
  return resolve(env.LILKA_AGENTS_HOME?.trim() || join(homedir(), '.agents'));
}
