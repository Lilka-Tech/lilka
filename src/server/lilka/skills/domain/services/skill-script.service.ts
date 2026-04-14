import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import { SkillExecutionContract } from '../contracts/skill-execution.contract';
import { SkillRepositoryService } from '../repositories/skill.repository';
import { SkillFileRepositoryService } from '../repositories/skill-file.repository';
import { SkillFileSyncService } from './skill-file-sync.service';

export interface ManifestScript {
  name: string;
  description: string;
  entrypoint: string;
  arguments: { name: string; type: string; required: boolean; description: string }[];
}

@Injectable()
export class SkillScriptService {
  private readonly skillsDir = path.join(os.homedir(), '.agents', 'skills');

  constructor(
    private readonly repo: SkillRepositoryService,
    private readonly fileRepo: SkillFileRepositoryService,
    private readonly fileSyncService: SkillFileSyncService,
    @Inject(SkillExecutionContract) private readonly executor: SkillExecutionContract,
  ) {}

  async getSkillScripts(skillId: string): Promise<ManifestScript[]> {
    const files = await this.fileRepo.findBySkillId(skillId);
    const manifest = files.find(
      (file: { path: string; content: string }) => file.path === 'manifest.json',
    );
    if (!manifest) return [];
    return SkillScriptService.parseManifestScripts(manifest.content);
  }

  async executeScript(
    skillId: string,
    scriptName: string,
    args: Record<string, string>,
  ): Promise<{ stdout: string; stderr: string }> {
    const skill = await this.repo.findById(skillId);
    if (!skill) throw new Error('Skill not found');

    const scripts = await this.getSkillScripts(skillId);
    const script = scripts.find((item) => item.name === scriptName);
    if (!script) throw new Error(`Script "${scriptName}" not found`);

    await this.fileSyncService.syncToFilesystem(skillId);

    const skillDir = path.join(this.skillsDir, skill.name);
    const scriptPath = SkillScriptService.resolveSkillScriptPath(skillDir, script.entrypoint);

    await fs.promises.chmod(scriptPath, 0o755);

    const argValues = script.arguments
      .filter((arg) => args[arg.name] !== undefined)
      .map((arg) => args[arg.name]);

    const { stdout, stderr } = await this.executor.execAsync(scriptPath, argValues, {
      timeout: 30000,
      cwd: process.cwd(),
    });

    return { stdout, stderr };
  }

  static parseManifestScripts(manifestContent: string): ManifestScript[] {
    try {
      const parsed = JSON.parse(manifestContent);
      return parsed.scripts || [];
    } catch {
      return [];
    }
  }

  static resolveSkillScriptPath(skillDir: string, entrypoint: string): string {
    const scriptPath = path.resolve(skillDir, entrypoint);
    if (!scriptPath.startsWith(skillDir + path.sep)) {
      throw new Error(`Invalid script entrypoint: ${entrypoint}`);
    }
    return scriptPath;
  }
}
