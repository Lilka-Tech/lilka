import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import { LoggerContract } from '../contracts/logger.contract';

const execAsync = promisify(exec);

const ANSI_ESCAPE_REGEX = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const BOX_DRAWING_REGEX = /[\u2500-\u257F]/g;

function stripAnsi(str: string): string {
  return str.replace(ANSI_ESCAPE_REGEX, '').replace(BOX_DRAWING_REGEX, '');
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function getExecOutput(error: unknown): string {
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
  return stripAnsi(stdout + stderr);
}

@Injectable()
export class SkillCliService {
  constructor(private readonly logger: LoggerContract) {}

  async find(query: string): Promise<
    {
      name: string;
      description: string;
      repo: string;
    }[]
  > {
    try {
      const { stdout, stderr } = await execAsync(`bunx skills find "${query}" 2>&1`, {
        timeout: 30000,
        env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
      });
      const output = stripAnsi(stdout + (stderr || ''));
      return this.parseFindOutput(output);
    } catch (error) {
      const output = getExecOutput(error);
      if (output.includes('No skills found') || output.includes('0 results')) {
        return [];
      }
      const message = getErrorMessage(error);
      this.logger.error(`Find failed: ${output || message}`);
      throw new Error(`Falha ao buscar skills: ${message}`);
    }
  }

  async install(repo: string, skillName?: string): Promise<void> {
    let cmd = `bunx skills add ${repo}`;
    if (skillName) cmd += ` --skill "${skillName}"`;
    cmd += ' --dir ~/.agents/skills';

    try {
      await execAsync(cmd, { timeout: 60000 });
    } catch (error) {
      const out = getExecOutput(error);

      if (!out.includes('already installed') && !out.includes('installed successfully')) {
        this.logger.error(`Install failed: ${out}`);
        throw new Error(out || getErrorMessage(error));
      }
    }
  }

  async remove(skillName: string): Promise<void> {
    try {
      await execAsync(`bunx skills remove "${skillName}" --dir ~/.agents/skills 2>&1`, {
        timeout: 30000,
      });
    } catch (error) {
      const out = getExecOutput(error);

      if (!out.includes('not found') && !out.includes('removed')) {
        this.logger.error(`Remove failed: ${out}`);
        throw new Error(out || getErrorMessage(error));
      }
    }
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

      // Match pattern: owner/repo@skill-name  NNK installs
      const match = line.match(/^([a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+@[a-zA-Z0-9_.-]+)/);
      if (!match) continue;

      const fullRef = match[1];
      const parts = fullRef.split('@');
      const ownerRepo = parts[0];
      const skillName = parts[1] || ownerRepo.split('/').pop() || fullRef;

      // Next line might have the URL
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
