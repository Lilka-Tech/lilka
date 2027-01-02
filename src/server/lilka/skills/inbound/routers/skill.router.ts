import { BadRequestException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import {
  CloneSkillToProjectInput,
  type CreateSkillFileInput,
  CreateSkillFileSchema,
  type CreateSkillInput,
  DeleteSkillFileByIdInput,
  DeleteSkillFileMutationInput,
  FindOnlineSkillsQueryInput,
  InstallSkillMutationInput,
  MutationCreateSkillInput,
  MutationDeleteSkillInput,
  MutationUpdateSkillInput,
  QuerySkillByIdInput,
  QuerySkillFilesInput,
  QuerySkillsInput,
  QuerySkillUsagesInput,
  SkillCatalogPageInputSchema,
  type UpdateSkillFileInput,
  UpdateSkillFileSchema,
  type UpdateSkillInput,
} from '@/server/lilka/skills/domain/types/skill.types';
import { parseSkillToolYaml } from '@/server/shared/dotagents/dotagents-tool.schema';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { skillStartupDiagnostics } from '@/server/shared/helpers/skill-startup-observability';
import { throwDomainError } from '@/server/shared/trpc/domain-error';
import { SkillStartupDiagnosticsSchema } from '@/server/shared/types/skill-startup-diagnostics';
import type { UUID } from '@/server/shared/types/uuid';
import { SkillEntity } from '../../domain/entities/skill.entity';
import { SkillFileEntity } from '../../domain/entities/skill-file.entity';
import { RemoteSkillImportService } from '../../domain/services/remote-skill-import.service';
import {
  type ExecuteSkillCatalogScriptInput,
  ExecuteSkillCatalogScriptInputSchema,
  type InstallCatalogSkillInput,
  InstallCatalogSkillInputSchema,
  type ReadSkillCatalogInput,
  ReadSkillCatalogInputSchema,
  type SaveRemoteSkillInput,
  SaveRemoteSkillInputSchema,
  type SearchSkillCatalogInput,
  SearchSkillCatalogInputSchema,
} from '../../domain/types/skill-catalog.types';
import { CloneSkillToProjectUseCase } from '../../domain/use-cases/clone-skill-to-project.use-case';
import { CreateSkillUseCase } from '../../domain/use-cases/create-skill.use-case';
import { CreateSkillFileUseCase } from '../../domain/use-cases/create-skill-file.use-case';
import { DeleteSkillUseCase } from '../../domain/use-cases/delete-skill.use-case';
import { DeleteSkillFileUseCase } from '../../domain/use-cases/delete-skill-file.use-case';
import { DeleteSkillWithFileUseCase } from '../../domain/use-cases/delete-skill-with-file.use-case';
import { ExecuteSkillCatalogScriptUseCase } from '../../domain/use-cases/execute-skill-catalog-script.use-case';
import { FindOnlineSkillsUseCase } from '../../domain/use-cases/find-online-skills.use-case';
import { InstallCatalogSkillUseCase } from '../../domain/use-cases/install-catalog-skill.use-case';
import { InstallSkillUseCase } from '../../domain/use-cases/install-skill.use-case';
import { QuerySkillByIdUseCase } from '../../domain/use-cases/query-skill-by-id.use-case';
import { QuerySkillFilesUseCase } from '../../domain/use-cases/query-skill-files.use-case';
import { QuerySkillUsagesUseCase } from '../../domain/use-cases/query-skill-usages.use-case';
import { QuerySkillsUseCase } from '../../domain/use-cases/query-skills.use-case';
import { ReadSkillCatalogFileUseCase } from '../../domain/use-cases/read-skill-catalog-file.use-case';
import { SearchSkillCatalogUseCase } from '../../domain/use-cases/search-skill-catalog.use-case';
import { UpdateSkillUseCase } from '../../domain/use-cases/update-skill.use-case';
import { UpdateSkillFileUseCase } from '../../domain/use-cases/update-skill-file.use-case';
import {
  DeleteSkillFileResponseSchema,
  DeleteSkillResponseSchema,
  ExecuteSkillCatalogScriptOutput,
  InstallCatalogSkillOutput,
  InstallSkillResponseSchema,
  OnlineSkillListResponseSchema,
  ReadSkillCatalogOutput,
  type SaveSkillToolInput,
  SaveSkillToolInputSchema,
  SearchSkillCatalogOutput,
  SkillEnvDriftResponseSchema,
  SkillFileResponseSchema,
  SkillListResponseSchema,
  SkillResponseSchema,
  SkillToolAdapterListResponseSchema,
  SkillToolInputSchema,
  SkillToolResponseSchema,
  SkillUsageResponseSchema,
  toSkillFileListResponse,
  toSkillFileResponse,
  toSkillListResponse,
  toSkillResponse,
} from '../dtos/skill.dto';
import { listSkillToolAdapters } from '../queries/list-skill-tools';
import { querySkillCatalogPage } from '../queries/query-skill-catalog-page';

@Router()
export class SkillRouter {
  constructor(
    @InjectPinoLogger(SkillRouter.name)
    private readonly logger: PinoLogger,
    private readonly querySkillsUseCase: QuerySkillsUseCase,
    private readonly querySkillByIdUseCase: QuerySkillByIdUseCase,
    private readonly createSkillUseCase: CreateSkillUseCase,
    private readonly cloneSkillToProjectUseCase: CloneSkillToProjectUseCase,
    private readonly updateSkillUseCase: UpdateSkillUseCase,
    private readonly deleteSkillUseCase: DeleteSkillUseCase,
    private readonly deleteSkillWithFileUseCase: DeleteSkillWithFileUseCase,
    private readonly findOnlineSkillsUseCase: FindOnlineSkillsUseCase,
    private readonly installSkillUseCase: InstallSkillUseCase,
    private readonly searchSkillCatalogUseCase: SearchSkillCatalogUseCase,
    private readonly readSkillCatalogFileUseCase: ReadSkillCatalogFileUseCase,
    private readonly installCatalogSkillUseCase: InstallCatalogSkillUseCase,
    private readonly executeSkillCatalogScriptUseCase: ExecuteSkillCatalogScriptUseCase,
    private readonly remoteSkillImportService: RemoteSkillImportService,
    private readonly querySkillFilesUseCase: QuerySkillFilesUseCase,
    private readonly querySkillUsagesUseCase: QuerySkillUsagesUseCase,
    private readonly createSkillFileUseCase: CreateSkillFileUseCase,
    private readonly updateSkillFileUseCase: UpdateSkillFileUseCase,
    private readonly deleteSkillFileUseCase: DeleteSkillFileUseCase,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  @Query({ output: SkillStartupDiagnosticsSchema })
  querySkillStartupDiagnostics() {
    return skillStartupDiagnostics(this.dataSource);
  }

  @Query({
    input: SkillCatalogPageInputSchema,
    output: z.object({ items: SkillResponseSchema.omit({ files: true }).array(), nextCursor: z.string().nullable() }),
  })
  async querySkillCatalog(@Input() input: z.input<typeof SkillCatalogPageInputSchema>) {
    return querySkillCatalogPage(this.dataSource, input);
  }

  @Query({
    input: QuerySkillsInput,
    output: SkillListResponseSchema,
  })
  async querySkills(
    @Input()
    input?: { includeInvalid?: boolean; projectId?: string; includeGlobal?: boolean; includeReadOnly?: boolean; metadataOnly?: boolean },
  ) {
    this.logger.debug(`input=${JSON.stringify(input ?? {})}`);
    if (input?.metadataOnly) {
      let cursor: string | null = null;
      const items: Awaited<ReturnType<typeof querySkillCatalogPage>>['items'] = [];
      let bytes = 0;
      do {
        const page = await querySkillCatalogPage(this.dataSource, { ...input, cursor, limit: 200 });
        for (const item of page.items) {
          bytes += Buffer.byteLength(JSON.stringify(item));
          if (bytes > 8 * 1024 * 1024 || items.length >= 5000) throw new BadRequestException('SKILL_CATALOG_REQUIRES_PAGING');
          items.push(item);
        }
        cursor = page.nextCursor;
      } while (cursor);
      return items;
    }
    const [result, error] = await ResultHelper.execute(async () => {
      const [skills, err] = await this.querySkillsUseCase.execute(input);
      if (err) throw err;
      if (!skills) throw new Error('QuerySkillsUseCase returned no skills');
      return toSkillListResponse(skills);
    });

    if (error) throw error;
    this.logger.debug('completed');
    return result;
  }

  @Query({
    input: QuerySkillByIdInput,
    output: SkillResponseSchema.nullable(),
  })
  async querySkillById(@Input() data: { id: string }) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const [result, error] = await ResultHelper.execute(async () => {
      const [skill, err] = await this.querySkillByIdUseCase.execute(data.id);
      if (err) throw err;
      return skill ? toSkillResponse(skill) : null;
    });

    if (error) throw error;
    this.logger.debug('completed');
    return result;
  }

  @Mutation({
    input: FindOnlineSkillsQueryInput,
    output: OnlineSkillListResponseSchema,
  })
  async findOnlineSkills(@Input() input: { query: string }) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    try {
      const result = await this.findOnlineSkillsUseCase.execute(input.query);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: SearchSkillCatalogInputSchema,
    output: SearchSkillCatalogOutput,
  })
  async searchSkillCatalog(@Input() input: SearchSkillCatalogInput) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    try {
      const result = await this.searchSkillCatalogUseCase.execute(input);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: ReadSkillCatalogInputSchema,
    output: ReadSkillCatalogOutput,
  })
  async readSkillCatalogFile(@Input() input: ReadSkillCatalogInput) {
    this.logger.debug(`input=${JSON.stringify({ ref: input.ref, path: input.path ?? 'SKILL.md' })}`);
    try {
      const result = await this.readSkillCatalogFileUseCase.execute(input);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: InstallCatalogSkillInputSchema,
    output: InstallCatalogSkillOutput,
  })
  async installCatalogSkill(@Input() input: InstallCatalogSkillInput) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    try {
      const result = await this.installCatalogSkillUseCase.execute(input);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: SaveRemoteSkillInputSchema,
    output: InstallCatalogSkillOutput,
  })
  async saveRemoteSkill(@Input() input: SaveRemoteSkillInput) {
    this.logger.debug(`input=${JSON.stringify({ name: input.name, files: input.files.length })}`);
    const result = await this.remoteSkillImportService.importFiles(input);
    return { success: true, skillId: result.skillId };
  }

  @Mutation({
    input: ExecuteSkillCatalogScriptInputSchema,
    output: ExecuteSkillCatalogScriptOutput,
  })
  async executeSkillCatalogScript(@Input() input: ExecuteSkillCatalogScriptInput) {
    this.logger.debug(`input=${JSON.stringify({ ref: input.ref, scriptName: input.scriptName })}`);
    try {
      const result = await this.executeSkillCatalogScriptUseCase.execute(input);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throwDomainError(err);
    }
  }

  @Mutation({
    input: MutationCreateSkillInput,
    output: SkillResponseSchema.nullable(),
  })
  async createSkill(@Input() data: CreateSkillInput) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    try {
      if (!data.projectId) throw new Error('Project is required when creating a skill');
      const [skill, createError] = await this.createSkillUseCase.execute({ ...data, originProjectId: data.projectId });
      if (createError) throw createError;
      const result = skill ? toSkillResponse(skill) : null;
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: CloneSkillToProjectInput,
    output: SkillResponseSchema,
  })
  async cloneSkillToProject(@Input() input: { sourceSkillId: string; targetProjectId: string; requestedName?: string }) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    const skill = await this.cloneSkillToProjectUseCase.execute(input);
    return toSkillResponse(skill);
  }

  @Mutation({
    input: MutationUpdateSkillInput,
    output: SkillResponseSchema.nullable(),
  })
  async updateSkill(@Input() data: UpdateSkillInput) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    try {
      await this.assertEditableSkill(data.id);
      const [skill, updateError] = await this.updateSkillUseCase.execute(data);
      if (updateError) throw updateError;
      const result = skill ? toSkillResponse(skill) : null;
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationDeleteSkillInput,
    output: DeleteSkillResponseSchema,
  })
  async deleteSkill(@Input() data: { id: string }) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    try {
      await this.assertEditableSkill(data.id);
      const usages = await this.querySkillUsagesUseCase.execute(data.id);
      const deleteResult = await this.deleteSkillUseCase.execute(data.id);
      const affected = deleteResult.affected ?? 0;
      const result = { success: affected > 0, affected, detachedBindings: usages.filter((usage) => usage.consumerType === 'agent').length };
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({ input: QuerySkillUsagesInput, output: SkillUsageResponseSchema.array() })
  async querySkillUsages(@Input() input: { skillId: string }) {
    return this.querySkillUsagesUseCase.execute(input.skillId);
  }

  @Mutation({
    input: InstallSkillMutationInput,
    output: InstallSkillResponseSchema,
  })
  async installSkill(@Input() input: { repo: string; skillName?: string }) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    try {
      await this.installSkillUseCase.execute(input.repo, input.skillName);
      const result = { success: true };
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: DeleteSkillFileMutationInput,
    output: DeleteSkillFileResponseSchema,
  })
  async deleteSkillFile(@Input() input: { id: string }) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    try {
      await this.deleteSkillWithFileUseCase.execute(input.id);
      const result = { success: true };
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QuerySkillFilesInput,
    output: SkillFileResponseSchema.array(),
  })
  async querySkillFiles(@Input() data: { skillId: string }) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    try {
      const files = await this.querySkillFilesUseCase.execute(data.skillId);
      const result = toSkillFileListResponse(files);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: CreateSkillFileSchema,
    output: SkillFileResponseSchema,
  })
  async createSkillFile(@Input() data: CreateSkillFileInput) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    try {
      await this.assertEditableSkill(data.skillId);
      const file = await this.createSkillFileUseCase.execute(data);
      const result = toSkillFileResponse(file);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: UpdateSkillFileSchema,
    output: SkillFileResponseSchema,
  })
  async updateSkillFile(@Input() data: UpdateSkillFileInput) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    try {
      await this.assertEditableFile(data.id);
      const file = await this.updateSkillFileUseCase.execute(data);
      if (!file) throw new Error('File not found after update');
      const result = toSkillFileResponse(file);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: DeleteSkillFileByIdInput,
  })
  async deleteSkillFileById(@Input() data: { fileId: string }) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    try {
      const file = await this.assertEditableFile(data.fileId);
      if (file.path.toLowerCase() === 'skill.md') throw new BadRequestException('SKILL.md is required and cannot be deleted');
      const result = await this.deleteSkillFileUseCase.execute(data.fileId);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({ output: SkillToolAdapterListResponseSchema })
  async listSkillTools() {
    return listSkillToolAdapters(this.dataSource);
  }

  @Query({ input: SkillToolInputSchema, output: SkillToolResponseSchema })
  async getSkillTool(@Input() input: { skillId: string }) {
    const [skillResult, files] = await Promise.all([this.querySkillByIdUseCase.execute(input.skillId), this.querySkillFilesUseCase.execute(input.skillId)]);
    const [skill, error] = skillResult;
    if (error) throw error;
    const file = files.find((item) => item.path.toLowerCase() === 'tool.yaml') ?? null;
    return { exists: Boolean(file), slug: skill?.name ?? input.skillId, rawYaml: file?.content ?? null };
  }

  @Mutation({ input: SaveSkillToolInputSchema, output: SkillToolResponseSchema })
  async saveSkillTool(@Input() input: SaveSkillToolInput) {
    await this.assertEditableSkill(input.skillId);
    parseSkillToolYaml(input.rawYaml);
    const files = await this.querySkillFilesUseCase.execute(input.skillId);
    const existing = files.find((item) => item.path.toLowerCase() === 'tool.yaml');
    if (existing) await this.updateSkillFileUseCase.execute({ id: existing.id, content: input.rawYaml });
    else await this.createSkillFileUseCase.execute({ skillId: input.skillId, path: 'tool.yaml', content: input.rawYaml });
    return this.getSkillTool({ skillId: input.skillId });
  }

  @Mutation({ input: SkillToolInputSchema, output: z.boolean() })
  async deleteSkillTool(@Input() input: { skillId: string }) {
    const files = await this.querySkillFilesUseCase.execute(input.skillId);
    const existing = files.find((item) => item.path.toLowerCase() === 'tool.yaml');
    if (!existing) return false;
    await this.deleteSkillFileUseCase.execute(existing.id);
    return true;
  }

  @Query({ input: SkillToolInputSchema, output: SkillEnvDriftResponseSchema })
  async getSkillEnvDrift(@Input() input: { skillId: string }) {
    const files = await this.querySkillFilesUseCase.execute(input.skillId);
    const example = files.find((item) => item.path === '.env.example')?.content ?? null;
    const env = files.find((item) => item.path === '.env')?.content ?? null;
    const requiredKeys = example ? [...example.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)].map((match) => match[1]!) : [];
    const present = new Set(env ? [...env.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)].map((match) => match[1]!) : []);
    return {
      hasEnvExample: example !== null,
      envFileExists: env !== null,
      requiredKeys,
      missingKeys: requiredKeys.filter((key) => !present.has(key)),
    };
  }

  private async assertEditableSkill(skillId: string): Promise<void> {
    const skill = await this.dataSource.getRepository(SkillEntity).findOneBy({ id: skillId });
    if (!skill) throw new BadRequestException('Skill not found');
    if (!skill.originProjectId || skill.originCapabilityId) throw new BadRequestException('This skill is read-only; clone it into a project first');
  }

  private async assertEditableFile(fileId: string): Promise<SkillFileEntity> {
    const file = await this.dataSource.getRepository(SkillFileEntity).findOne({ where: { id: fileId as UUID }, relations: ['skill'] });
    if (!file?.skill) throw new BadRequestException('Skill file not found');
    await this.assertEditableSkill(file.skill.id);
    return file;
  }
}
