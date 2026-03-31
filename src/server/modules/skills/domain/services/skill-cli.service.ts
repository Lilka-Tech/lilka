import { execFile } from 'node:child_process';
import * as os from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Injectable, Logger } from '@nestjs/common';

const execFileAsync = promisify(execFile);

function stripAnsi(str: string): string {
  return str.replace(/\x1B\[[0-9;]*m/g, '').replace(/[\u2500-\u257F]/g, '');
}

@Injectable()
export class SkillCliService {
  private readonly logger = new Logger(SkillCliService.name);

  async find(query: string): Promise<
    {
      name: string;
      description: string;
      repo: string;
    }[]
  > {
    try {
      const { stdout, stderr } = await execFileAsync('npx', ['skills', 'find', query], {
        timeout: 30000,
        env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
      });
      const output = stripAnsi(stdout + (stderr || ''));
      return this.parseFindOutput(output);
    } catch (error: any) {
      const output = stripAnsi((error.stdout || '') + (error.stderr || ''));
      if (output.includes('No skills found') || output.includes('0 results')) {
        return [];
      }
      this.logger.error(`Find failed: ${output || error.message}`);
      throw new Error(`Falha ao buscar skills: ${error.message}`);
    }
  }

  async install(repo: string, skillName?: string): Promise<void> {
    const args = ['skills', 'add', repo];
    if (skillName) args.push('--skill', skillName);
    args.push('--dir', join(os.homedir(), '.agents', 'skills'));

    try {
      await execFileAsync('npx', args, { timeout: 60000 });
    } catch (error: any) {
      const out = stripAnsi(((error.stdout || '') + (error.stderr || '')) as string);

      if (!out.includes('already installed') && !out.includes('installed successfully')) {
        this.logger.error(`Install failed: ${out}`);
        throw new Error(out || error.message);
      }
    }
  }

  async remove(skillName: string): Promise<void> {
    try {
      await execFileAsync(
        'npx',
        ['skills', 'remove', skillName, '--dir', join(os.homedir(), '.agents', 'skills')],
        {
          timeout: 30000,
        },
      );
    } catch (error: any) {
      const out = stripAnsi(((error.stdout || '') + (error.stderr || '')) as string);

      if (!out.includes('not found') && !out.includes('removed')) {
        this.logger.error(`Remove failed: ${out}`);
        throw new Error(out || error.message);
      }
    }
  }

  private parseFindOutput(output: string) {
    const skills: {
      name: string;
      description: string;
      repo: string;
    }[] = [];

    const lines = output.split('\n').map((l) => l.trim()).filter(Boolean);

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

      const displayName = skillName
        .replace(/-/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());

      skills.push({
        name: displayName,
        description: url ? `${ownerRepo} - ${url}` : `Skill from ${ownerRepo}`,
        repo: fullRef,
      });
    }

    return skills;
  }
}
