import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function resolveAcpMcpScript(name: string, directory = __dirname): string {
  const js = join(directory, `${name}.js`);
  if (existsSync(js)) return js;
  const packaged = join(directory, 'messages', 'outbound', 'adapters', `${name}.js`);
  if (existsSync(packaged)) return packaged;
  return join(directory, `${name}.ts`);
}
