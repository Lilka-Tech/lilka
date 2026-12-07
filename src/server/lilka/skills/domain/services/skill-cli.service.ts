import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ExecHelper } from '../../../../shared/helpers/exec.helper';
import { resolveSkillStorageRoot } from './skill-storage-root';

@Injectable()
export class SkillCliService {
  private static readonly ANSI_ESCAPE_REGEX = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
  private static readonly BOX_DRAWING_REGEX = /[\u2500-\u257F]/g;

  constructor(
    @InjectPinoLogger(SkillCliService.name)
    private readonly logger: PinoLogger,
  ) {}

  async find(query: string): Promise<
    {
      name: string;
      description: string;
      repo: string;
    }[]
  > {
    try {
      const { stdout, stderr } = await ExecHelper.execFile('bunx', ['skills', 'find', query], {
        timeout: 30000,
        // biome-ignore lint/style/useNamingConvention: standard POSIX environment variable names
        env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' } as Record<string, string | undefined>,
      });
      const output = SkillCliService.stripAnsi(stdout + (stderr || ''));
      return this.parseFindOutput(output);
    } catch (error) {
      const output = SkillCliService.getExecOutput(error);
      if (output.includes('No skills found') || output.includes('0 results')) {
        return [];
      }
      const message = SkillCliService.getErrorMessage(error);
      this.logger.error(`Find failed: ${output || message}`);
      throw new Error(`Falha ao buscar skills: ${message}`);
    }
  }

  async install(repo: string, skillName?: string): Promise<void> {
    const args = ['skills', 'add', repo, '--dir', resolveSkillStorageRoot()];
    if (skillName) args.push('--skill', skillName);

    try {
      await ExecHelper.execFile('bunx', args, { timeout: 60000 });
    } catch (error) {
      const out = SkillCliService.getExecOutput(error);

      if (!out.includes('already installed') && !out.includes('installed successfully')) {
        this.logger.error(`Install failed: ${out}`);
        throw new Error(out || SkillCliService.getErrorMessage(error));
      }
    }
  }

  async remove(skillName: string): Promise<void> {
    try {
      await ExecHelper.execFile('bunx', ['skills', 'remove', skillName, '--dir', resolveSkillStorageRoot()], { timeout: 30000 });
    } catch (error) {
      const out = SkillCliService.getExecOutput(error);

      if (!out.includes('not found') && !out.includes('removed')) {
        this.logger.error(`Remove failed: ${out}`);
        throw new Error(out || SkillCliService.getErrorMessage(error));
      }
    }
  }

  private static stripAnsi(str: string): string {
    return str.replace(SkillCliService.ANSI_ESCAPE_REGEX, '').replace(SkillCliService.BOX_DRAWING_REGEX, '');
  }

  private static getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private static getExecOutput(error: unknown): string {
    let stdout = '';
    let stderr = '';
    if (typeof error === 'object' && error !== null) {
      if ('stdout' in error && typeof (error as { stdout?: unknown }).stdout === 'string') {
        stdout = (error as { stdout: string }).stdout;
      }
      if ('stderr' in error && typeof (error as { stderr?: unknown }).stderr === 'string') {
        stderr = (error as { stderr: string }).stderr;
      }
    }
    return SkillCliService.stripAnsi(stdout + stderr);
  }

  private parseFindOutput(output: string) {
    const skills: {
      name: string;
      description: string;
      repo: string;
    }[] = [];

    const lines = output
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      const match = line.match(/^([a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+@[a-zA-Z0-9_.-]+)/);
      if (!match) continue;

      const fullRef = match[1];
      const parts = fullRef.split('@');
      const ownerRepo = parts[0];
      const skillName = parts[1] || ownerRepo.split('/').pop() || fullRef;

      let url = '';
      if (i + 1 < lines.length) {
        const nextLine = lines[i + 1];
        const urlMatch = nextLine.match(/(https?:\/\/[^\s]+)/);
        if (urlMatch) {
          url = urlMatch[1];
          i++;
        }
      }

      const displayName = skillName.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

      skills.push({
        name: displayName,
        description: url ? `${ownerRepo} - ${url}` : `Skill from ${ownerRepo}`,
        repo: fullRef,
      });
    }

    return skills;
  }
}
