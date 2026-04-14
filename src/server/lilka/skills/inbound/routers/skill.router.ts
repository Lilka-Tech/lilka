import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateSkillFileInput,
  CreateSkillFileSchema,
  type CreateSkillInput,
  DeleteSkillFileByIdInput,
  DeleteSkillFileMutationInput,
  DeleteSkillFileMutationOutput,
  FindOnlineSkillsQueryInput,
  FindOnlineSkillsQueryOutput,
  InstallSkillMutationInput,
  InstallSkillMutationOutput,
  MutationCreateSkillInput,
  MutationCreateSkillOutput,
  MutationDeleteSkillInput,
  MutationDeleteSkillOutput,
  MutationUpdateSkillInput,
  MutationUpdateSkillOutput,
  QuerySkillByIdInput,
  QuerySkillByIdOutput,
  QuerySkillFilesInput,
  QuerySkillFilesOutput,
  QuerySkillsOutput,
  SkillFileSchema,
  type UpdateSkillFileInput,
  UpdateSkillFileSchema,
  type UpdateSkillInput,
} from '@/server/lilka/skills/domain/dtos/skill.dto';
import { CreateSkillFileUseCase } from '../../domain/use-cases/create-skill-file.use-case';
import { CreateSkillUseCase } from '../../domain/use-cases/create-skill.use-case';
import { DeleteSkillFileUseCase } from '../../domain/use-cases/delete-skill-file.use-case';
import { DeleteSkillWithFileUseCase } from '../../domain/use-cases/delete-skill-with-file.use-case';
import { DeleteSkillUseCase } from '../../domain/use-cases/delete-skill.use-case';
import { FindOnlineSkillsUseCase } from '../../domain/use-cases/find-online-skills.use-case';
import { InstallSkillUseCase } from '../../domain/use-cases/install-skill.use-case';
import { QuerySkillByIdUseCase } from '../../domain/use-cases/query-skill-by-id.use-case';
import { QuerySkillFilesUseCase } from '../../domain/use-cases/query-skill-files.use-case';
import { QuerySkillsUseCase } from '../../domain/use-cases/query-skills.use-case';
import { UpdateSkillFileUseCase } from '../../domain/use-cases/update-skill-file.use-case';
import { UpdateSkillUseCase } from '../../domain/use-cases/update-skill.use-case';
import { SkillFormatter } from '../formatters/skill.formatter';

@Router({ alias: 'skillRouter' })
export class SkillRouter {
  constructor(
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
    output: QuerySkillsOutput,
  })
  async querySkills() {
    const skills = await this.querySkillsUseCase.execute();
    return this.skillFormatter.toDtoList(skills);
  }

  @Query({
    input: QuerySkillByIdInput,
    output: QuerySkillByIdOutput,
  })
  async querySkillById(@Input() id: string) {
    const skill = await this.querySkillByIdUseCase.execute(id);
    return skill ? this.skillFormatter.toDto(skill) : null;
  }

  @Mutation({
    input: FindOnlineSkillsQueryInput,
    output: FindOnlineSkillsQueryOutput,
  })
  findOnlineSkills(@Input() input: { query: string }) {
    return this.findOnlineSkillsUseCase.execute(input.query);
  }

  @Mutation({
    input: MutationCreateSkillInput,
    output: MutationCreateSkillOutput,
  })
  async createSkill(@Input() data: CreateSkillInput) {
    const skill = await this.createSkillUseCase.execute(data);
    return skill ? this.skillFormatter.toDto(skill) : null;
  }

  @Mutation({
    input: MutationUpdateSkillInput,
    output: MutationUpdateSkillOutput,
  })
  async updateSkill(@Input() data: UpdateSkillInput) {
    const skill = await this.updateSkillUseCase.execute(data);
    return skill ? this.skillFormatter.toDto(skill) : null;
  }

  @Mutation({
    input: MutationDeleteSkillInput,
    output: MutationDeleteSkillOutput,
  })
  async deleteSkill(@Input() id: string) {
    return this.deleteSkillUseCase.execute(id);
  }

  @Mutation({
    input: InstallSkillMutationInput,
    output: InstallSkillMutationOutput,
  })
  async installSkill(@Input() input: { repo: string; skillName?: string }) {
    await this.installSkillUseCase.execute(input.repo, input.skillName);
    return { success: true };
  }

  @Mutation({
    input: DeleteSkillFileMutationInput,
    output: DeleteSkillFileMutationOutput,
  })
  async deleteSkillFile(@Input() input: { id: string }) {
    await this.deleteSkillWithFileUseCase.execute(input.id);
    return { success: true };
  }

  @Query({
    input: QuerySkillFilesInput,
    output: QuerySkillFilesOutput,
  })
  async querySkillFiles(@Input() skillId: string) {
    const files = await this.querySkillFilesUseCase.execute(skillId);
    return this.skillFormatter.toFileDtoList(files);
  }

  @Mutation({
    input: CreateSkillFileSchema,
    output: SkillFileSchema,
  })
  async createSkillFile(@Input() data: CreateSkillFileInput) {
    const file = await this.createSkillFileUseCase.execute(data);
    return this.skillFormatter.toFileDto(file);
  }

  @Mutation({
    input: UpdateSkillFileSchema,
    output: SkillFileSchema,
  })
  async updateSkillFile(@Input() data: UpdateSkillFileInput) {
    const file = await this.updateSkillFileUseCase.execute(data);
    if (!file) throw new Error('File not found after update');
    return this.skillFormatter.toFileDto(file);
  }

  @Mutation({
    input: DeleteSkillFileByIdInput,
  })
  deleteSkillFileById(@Input() fileId: string) {
    return this.deleteSkillFileUseCase.execute(fileId);
  }
}
