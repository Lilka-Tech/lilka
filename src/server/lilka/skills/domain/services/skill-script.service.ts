import * as fs from 'node:fs';
import * as path from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { SkillExecutionContract } from '../contracts/skill-execution.contract';
import { SkillRepository } from '../repositories/skill.repository';
import { SkillFileRepository } from '../repositories/skill-file.repository';
import type { ManifestScript } from '../types/skill.types';
import { SkillFileSyncService } from './skill-file-sync.service';
import { assertSkillMemorySources } from './skill-memory-source-guard';
import { resolveSkillStorageRoot, skillStorageKey } from './skill-storage-root';

export type { ManifestScript };

@Injectable()
export class SkillScriptService {
  private readonly skillsDir = resolveSkillStorageRoot();

  constructor(
    @InjectPinoLogger(SkillScriptService.name)
    private readonly logger: PinoLogger,
    private readonly repo: SkillRepository,
    private readonly fileRepo: SkillFileRepository,
    private readonly fileSyncService: SkillFileSyncService,
    private readonly executor: SkillExecutionContract,
    @Optional() @InjectDataSource() private readonly db?: DataSource,
  ) {}

  async getSkillScripts(skillId: string): Promise<ManifestScript[]> {
    this.logger.debug(`input=skillId="${skillId}"`);
    if (this.db) await assertSkillMemorySources(this.db, skillId);
    const files = await this.fileRepo.findBySkillId(skillId);
    const manifest = files.find((file: { path: string; content: string }) => file.path === 'manifest.json');
    if (!manifest) {
      this.logger.debug(`completed`);
      return [];
    }
    const result = SkillScriptService.parseManifestScripts(manifest.content);
    this.logger.debug(`completed`);
    return result;
  }

  async executeScript(skillId: string, scriptName: string, args: Record<string, string>): Promise<{ stdout: string; stderr: string }> {
    this.logger.debug(`input=skillId="${skillId}", scriptName="${scriptName}"`);
    if (this.db) await assertSkillMemorySources(this.db, skillId);
    const [skill, scripts] = await Promise.all([this.repo.findById(skillId), this.getSkillScripts(skillId)]);
    if (!skill) throw new Error('Skill not found');

    const script = scripts.find((item) => item.name === scriptName);
    if (!script) throw new Error(`Script "${scriptName}" not found`);

    if (this.db) await assertSkillMemorySources(this.db, skillId);
    await this.fileSyncService.syncToFilesystem(skillId);

    const skillDir = path.join(this.skillsDir, skillStorageKey(skill));
    const scriptPath = SkillScriptService.resolveSkillScriptPath(skillDir, script.entrypoint);

    await fs.promises.chmod(scriptPath, 0o755);

    const argValues = script.arguments.filter((arg) => args[arg.name] !== undefined).map((arg) => args[arg.name]);

    const { stdout, stderr } = await this.executor.execAsync(scriptPath, argValues, {
      timeout: 30000,
      cwd: process.cwd(),
    });

    this.logger.debug(`completed`);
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
