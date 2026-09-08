import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function resolveAcpMcpScript(name: string): string {
  const js = join(__dirname, `${name}.js`);
  if (existsSync(js)) return js;
  return join(__dirname, `${name}.ts`);
}
