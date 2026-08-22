import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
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
  type UpdateSkillFileInput,
  UpdateSkillFileSchema,
  type UpdateSkillInput,
} from '@/server/lilka/skills/domain/types/skill.types';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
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
  SearchSkillCatalogOutput,
  SkillFileResponseSchema,
  SkillListResponseSchema,
  SkillResponseSchema,
  toSkillFileListResponse,
  toSkillFileResponse,
  toSkillListResponse,
  toSkillResponse,
} from '../dtos/skill.dto';

@Router()
export class SkillRouter {
  constructor(
    @InjectPinoLogger(SkillRouter.name)
    private readonly logger: PinoLogger,
    private readonly querySkillsUseCase: QuerySkillsUseCase,
    private readonly querySkillByIdUseCase: QuerySkillByIdUseCase,
    private readonly createSkillUseCase: CreateSkillUseCase,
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
    private readonly createSkillFileUseCase: CreateSkillFileUseCase,
    private readonly updateSkillFileUseCase: UpdateSkillFileUseCase,
    private readonly deleteSkillFileUseCase: DeleteSkillFileUseCase,
  ) {}

  @Query({
    input: QuerySkillsInput,
    output: SkillListResponseSchema,
  })
  async querySkills(@Input() input?: { includeInvalid?: boolean }) {
    this.logger.debug(`input=${JSON.stringify(input ?? {})}`);
    const [result, error] = await ResultHelper.execute(async () => {
      const [skills, err] = await this.querySkillsUseCase.execute({ includeInvalid: input?.includeInvalid });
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
      throw err;
    }
  }

  @Mutation({
    input: MutationCreateSkillInput,
    output: SkillResponseSchema.nullable(),
  })
  async createSkill(@Input() data: CreateSkillInput) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    try {
      const [skill, createError] = await this.createSkillUseCase.execute(data);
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
    input: MutationUpdateSkillInput,
    output: SkillResponseSchema.nullable(),
  })
  async updateSkill(@Input() data: UpdateSkillInput) {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    try {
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
      const deleteResult = await this.deleteSkillUseCase.execute(data.id);
      const affected = deleteResult.affected ?? 0;
      const result = { success: affected > 0, affected };
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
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
      const result = await this.deleteSkillFileUseCase.execute(data.fileId);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
