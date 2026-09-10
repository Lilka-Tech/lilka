import * as os from 'node:os';
import * as path from 'node:path';

/** Runtime overrides must isolate filesystem skills as well as the database. */
export function resolveSkillStorageRoot(env: NodeJS.ProcessEnv = process.env): string {
  const dataRoot = env.LILKA_DATA_DIR?.trim();
  return dataRoot ? path.resolve(dataRoot, 'skills') : path.join(os.homedir(), '.agents', 'skills');
}
