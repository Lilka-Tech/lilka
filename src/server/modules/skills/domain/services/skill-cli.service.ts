import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { Injectable, Logger } from '@nestjs/common';

const execAsync = promisify(exec);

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
      const { stdout } = await execAsync(`npx skills find "${query}" 2>&1`, {
        timeout: 30000,
      });
      return this.parseFindOutput(stdout);
    } catch (error: any) {
      throw new Error(`Failed to find skills: ${error.message}`);
    }
  }

  async install(repo: string, skillName?: string): Promise<void> {
    let cmd = `npx skills add ${repo}`;
    if (skillName) cmd += ` --skill "${skillName}"`;
    cmd += ' --dir ~/.agents/skills';

    try {
      await execAsync(cmd, { timeout: 60000 });
    } catch (error: any) {
      const out = ((error.stdout || '') + (error.stderr || '')) as string;

      if (!out.includes('already installed') && !out.includes('installed successfully')) {
        this.logger.error(`Install failed: ${out}`);
        throw new Error(out || error.message);
      }
    }
  }

  async remove(skillName: string): Promise<void> {
    try {
      await execAsync(`npx skills remove "${skillName}" --dir ~/.agents/skills 2>&1`, {
        timeout: 30000,
      });
    } catch (error: any) {
      const out = ((error.stdout || '') + (error.stderr || '')) as string;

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

    const lines = output.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();

      const match = line.match(/^\d+\.\s+(https?:\/\/github\.com\/[^\s]+|[^\s]+\/[^\s]+)/i);

      if (!match) continue;

      const repo = match[1].replace(/\.$/, '').trim();
      if (!repo || repo.toLowerCase().includes('no skills found')) continue;

      let description = '';

      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j].trim();

        if (next.match(/^\d+\./) || next.startsWith('npx skills') || !next) break;

        description += (description ? ' ' : '') + next;
      }

      const name = (repo.split('/').pop() || repo)
        .replace(/^agent-/, '')
        .replace(/-skill$/, '')
        .replace(/-/g, ' ')
        .trim();

      skills.push({
        name,
        description: description.replace(/^description:\s*/i, '').trim() || `Skill from ${repo}`,
        repo,
      });
    }

    return skills;
  }
}
