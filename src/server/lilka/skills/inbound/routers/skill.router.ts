import { PinoLogger } from 'nestjs-pino';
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
} from '@/server/lilka/skills/domain/dtos/skill.dto';
import { SkillResponseDto } from '@/server/lilka/skills/inbound/response-dtos/skill.response-dto';
import { CreateSkillUseCase } from '../../domain/use-cases/create-skill.use-case';
import { CreateSkillFileUseCase } from '../../domain/use-cases/create-skill-file.use-case';
import { DeleteSkillUseCase } from '../../domain/use-cases/delete-skill.use-case';
import { DeleteSkillFileUseCase } from '../../domain/use-cases/delete-skill-file.use-case';
import { DeleteSkillWithFileUseCase } from '../../domain/use-cases/delete-skill-with-file.use-case';
import { FindOnlineSkillsUseCase } from '../../domain/use-cases/find-online-skills.use-case';
import { InstallSkillUseCase } from '../../domain/use-cases/install-skill.use-case';
import { QuerySkillByIdUseCase } from '../../domain/use-cases/query-skill-by-id.use-case';
import { QuerySkillFilesUseCase } from '../../domain/use-cases/query-skill-files.use-case';
import { QuerySkillsUseCase } from '../../domain/use-cases/query-skills.use-case';
import { UpdateSkillUseCase } from '../../domain/use-cases/update-skill.use-case';
import { UpdateSkillFileUseCase } from '../../domain/use-cases/update-skill-file.use-case';
import { SkillFormatter } from '../formatters/skill.formatter';

@Router({ alias: 'skillRouter' })
export class SkillRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly querySkillsUseCase: QuerySkillsUseCase,
    private readonly querySkillByIdUseCase: QuerySkillByIdUseCase,
    private readonly createSkillUseCase: CreateSkillUseCase,
    private readonly updateSkillUseCase: UpdateSkillUseCase,
    private readonly deleteSkillUseCase: DeleteSkillUseCase,
    private readonly deleteSkillWithFileUseCase: DeleteSkillWithFileUseCase,
    private readonly findOnlineSkillsUseCase: FindOnlineSkillsUseCase,
    private readonly installSkillUseCase: InstallSkillUseCase,
    private readonly querySkillFilesUseCase: QuerySkillFilesUseCase,
    private readonly createSkillFileUseCase: CreateSkillFileUseCase,
    private readonly updateSkillFileUseCase: UpdateSkillFileUseCase,
    private readonly deleteSkillFileUseCase: DeleteSkillFileUseCase,
    private readonly skillFormatter: SkillFormatter,
  ) {}

  @Query({
    input: QuerySkillsInput,
    output: SkillResponseDto.QuerySkillsOutput,
  })
  async querySkills(@Input() input?: { includeInvalid?: boolean }) {
    this.logger.info(`input=${JSON.stringify(input ?? {})}`);
    try {
      const skills = await this.querySkillsUseCase.execute({ includeInvalid: input?.includeInvalid });
      const result = this.skillFormatter.toSkillListResponse(skills);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QuerySkillByIdInput,
    output: SkillResponseDto.QuerySkillByIdOutput,
  })
  async querySkillById(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const skill = await this.querySkillByIdUseCase.execute(data.id);
      const result = skill ? this.skillFormatter.toSkillResponse(skill) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: FindOnlineSkillsQueryInput,
    output: SkillResponseDto.FindOnlineSkillsQueryOutput,
  })
  async findOnlineSkills(@Input() input: { query: string }) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    try {
      const result = await this.findOnlineSkillsUseCase.execute(input.query);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationCreateSkillInput,
    output: SkillResponseDto.MutationCreateSkillOutput,
  })
  async createSkill(@Input() data: CreateSkillInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const skill = await this.createSkillUseCase.execute(data);
      const result = skill ? this.skillFormatter.toSkillResponse(skill) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationUpdateSkillInput,
    output: SkillResponseDto.MutationUpdateSkillOutput,
  })
  async updateSkill(@Input() data: UpdateSkillInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const skill = await this.updateSkillUseCase.execute(data);
      const result = skill ? this.skillFormatter.toSkillResponse(skill) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MutationDeleteSkillInput,
    output: SkillResponseDto.MutationDeleteSkillOutput,
  })
  async deleteSkill(@Input() data: { id: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.deleteSkillUseCase.execute(data.id);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: InstallSkillMutationInput,
    output: SkillResponseDto.InstallSkillMutationOutput,
  })
  async installSkill(@Input() input: { repo: string; skillName?: string }) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    try {
      await this.installSkillUseCase.execute(input.repo, input.skillName);
      const result = { success: true };
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: DeleteSkillFileMutationInput,
    output: SkillResponseDto.DeleteSkillFileMutationOutput,
  })
  async deleteSkillFile(@Input() input: { id: string }) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    try {
      await this.deleteSkillWithFileUseCase.execute(input.id);
      const result = { success: true };
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QuerySkillFilesInput,
    output: SkillResponseDto.QuerySkillFilesOutput,
  })
  async querySkillFiles(@Input() data: { skillId: string }) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const files = await this.querySkillFilesUseCase.execute(data.skillId);
      const result = this.skillFormatter.toSkillFileListResponse(files);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: CreateSkillFileSchema,
    output: SkillResponseDto.SkillFileResponse,
  })
  async createSkillFile(@Input() data: CreateSkillFileInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const file = await this.createSkillFileUseCase.execute(data);
      const result = this.skillFormatter.toSkillFileResponse(file);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: UpdateSkillFileSchema,
    output: SkillResponseDto.SkillFileResponse,
  })
  async updateSkillFile(@Input() data: UpdateSkillFileInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const file = await this.updateSkillFileUseCase.execute(data);
      if (!file) throw new Error('File not found after update');
      const result = this.skillFormatter.toSkillFileResponse(file);
      this.logger.info(`completed`);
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
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const result = await this.deleteSkillFileUseCase.execute(data.fileId);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
