import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, relative } from 'node:path';
import type { DataSource } from 'typeorm';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import type { SkillFileSyncService } from '@/server/lilka/skills/domain/services/skill-file-sync.service';
import { SkillScriptService } from '@/server/lilka/skills/domain/services/skill-script.service';
import { resolveSkillStorageRoot, skillStorageKey } from '@/server/lilka/skills/domain/services/skill-storage-root';

export class RegisteredSkillScriptCatalog {
  constructor(
    private readonly dataSource: DataSource,
    private readonly scripts: SkillScriptService,
    private readonly fileSync: SkillFileSyncService,
  ) {}

  async resolve(reference: string): Promise<{ argv: string[]; arguments: Array<{ required: boolean; type: string }>; readRoot: string } | null> {
    const registration = await this.registration(reference);
    if (!registration) return null;
    await this.fileSync.syncToFilesystem(registration.skill.id);
    const storageRoot = resolveSkillStorageRoot();
    const skillDir = join(storageRoot, skillStorageKey(registration.skill));
    const relativeSkillDir = relative(storageRoot, skillDir);
    if (relativeSkillDir.startsWith('..') || isAbsolute(relativeSkillDir)) throw new Error('HOOK_SCRIPT_INVALID_ROOT');
    // The sandbox grants the canonical read root. Execute through that same path,
    // since a user-owned skills directory may itself be a symlink.
    const path = await realpath(SkillScriptService.resolveSkillScriptPath(skillDir, registration.script.entrypoint));
    const mode = (await stat(path)).mode;
    const textualRuntime = ['.sh', '.bash', '.py', '.js', '.mjs', '.ts'].includes(extname(path).toLowerCase());
    const executableMode = textualRuntime && !(await readFile(path, 'utf8')).startsWith('#!') ? 0 : mode;
    return { argv: registeredScriptArgv(path, executableMode), arguments: registration.script.arguments, readRoot: skillDir };
  }

  async registration(reference: string) {
    const separator = reference.indexOf(':');
    if (separator < 1 || separator === reference.length - 1) return null;
    const skillId = reference.slice(0, separator);
    const name = reference.slice(separator + 1);
    const skill = await this.dataSource.getRepository(SkillEntity).findOneBy({ id: skillId });
    if (!skill) return null;
    const script = (await this.scripts.getSkillScripts(skillId)).find((item) => item.name === name);
    return script ? { skill, script } : null;
  }
}

export function registeredScriptArgv(path: string, mode: number): string[] {
  if ((mode & 0o111) !== 0) return [path];
  const extension = extname(path).toLowerCase();
  if (extension === '.sh') return ['/bin/sh', path];
  if (extension === '.bash') return ['/bin/bash', path];
  if (extension === '.py') return ['python3', path];
  if (extension === '.js' || extension === '.mjs' || extension === '.ts') return [process.execPath, path];
  throw new Error('HOOK_SCRIPT_NOT_EXECUTABLE');
}

export function validateScriptArguments(args: string[], definitions: Array<{ required: boolean; type: string }>): boolean {
  if (args.length > definitions.length || definitions.some((definition, index) => definition.required && args[index] === undefined)) return false;
  return args.every((arg, index) => {
    const type = definitions[index]?.type;
    if (type === 'string') return true;
    if (type === 'number') return Number.isFinite(Number(arg)) && arg.trim() !== '';
    if (type === 'boolean') return arg === 'true' || arg === 'false';
    return false;
  });
}
