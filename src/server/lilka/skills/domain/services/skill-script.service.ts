import * as fs from 'node:fs';
import * as path from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { SecretRuntimeResolverService } from '@/server/lilka/secrets/domain/services/secret-runtime-resolver.service';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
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
    @Optional() private readonly secretResolver?: SecretRuntimeResolverService,
    @Optional() private readonly getUserSettings?: GetOrCreateDefaultUserSettingsUseCase,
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

    const argValues = script.arguments.filter((arg) => args[arg.name] !== undefined).map((arg) => args[arg.name]);

    const runtimeEnv = await this.buildRuntimeEnv(skill.originProjectId ?? undefined);
    // Structured drafts need no executable bit or handwritten shebang. Keep
    // the same extension/runtime mapping used by registered Hook scripts.
    const interpreter = (
      { '.sh': '/bin/sh', '.bash': '/bin/bash', '.py': 'python3', '.js': process.execPath, '.mjs': process.execPath, '.ts': process.execPath } as Record<
        string,
        string
      >
    )[path.extname(scriptPath).toLowerCase()];
    if (!interpreter) await fs.promises.chmod(scriptPath, 0o755);
    const { stdout, stderr } = await this.executor.execAsync(interpreter ?? scriptPath, interpreter ? [scriptPath, ...argValues] : argValues, {
      timeout: 30000,
      cwd: process.cwd(),
      env: runtimeEnv,
    });

    this.logger.debug(`completed`);
    return { stdout, stderr };
  }

  private async buildRuntimeEnv(projectId?: string): Promise<Record<string, string> | undefined> {
    if (!this.secretResolver || !this.getUserSettings) return undefined;
    const settings = await this.getUserSettings.execute();
    const userId = settings.activeAccountId ?? settings.id;
    const baseEnv = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
    const { env } = await this.secretResolver.resolveEnv(baseEnv, { userId, projectId });
    return env;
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
