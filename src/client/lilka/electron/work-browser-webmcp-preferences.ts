import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export function readWebMcpPreference(file: string): boolean {
  try {
    return JSON.parse(readFileSync(file, 'utf8')).enabled === true;
  } catch {
    return false;
  }
}
export function writeWebMcpPreference(file: string, enabled: boolean): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, JSON.stringify({ enabled }), { mode: 0o600 });
  renameSync(temporary, file);
}

let effectiveWebMcp: boolean | undefined;
export function setEffectiveWebMcpEnabled(value: boolean): void {
  effectiveWebMcp = value;
}
export function effectiveWebMcpEnabled(): boolean {
  return effectiveWebMcp ?? process.env.LILKA_WORK_BROWSER_WEBMCP === '1';
}
