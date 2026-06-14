import { Injectable } from '@nestjs/common';
import { SkillRepository } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { CreateSkillUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill.use-case';
import { CreateSkillFileUseCase } from '@/server/lilka/skills/domain/use-cases/create-skill-file.use-case';
import { UpdateSkillFileUseCase } from '@/server/lilka/skills/domain/use-cases/update-skill-file.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { type ImprovementSkillTarget, SkillImprovementTargetContract } from '../../domain/contracts/improvement-targets.contract';

@Injectable()
export class SkillImprovementTargetAdapter implements SkillImprovementTargetContract {
  constructor(
    private readonly skillRepository: SkillRepository,
    private readonly createSkillUseCase: CreateSkillUseCase,
    private readonly createSkillFileUseCase: CreateSkillFileUseCase,
    private readonly updateSkillFileUseCase: UpdateSkillFileUseCase,
  ) {}

  async create(data: { name: string; description: string; files: Array<{ path: string; content: string }> }): Promise<ImprovementSkillTarget> {
    const [createdSkill, createError] = await this.createSkillUseCase.execute({ name: data.name, description: data.description });
    if (createError) throw createError;
    if (!createdSkill) throw new Error(`Skill creation returned no record: ${data.name}`);

    let currentSkill = createdSkill;
    const filesByPath = new Map(data.files.map((file) => [file.path.trim(), { path: file.path.trim(), content: file.content }]));

    for (const file of filesByPath.values()) {
      currentSkill = (await this.skillRepository.findById(currentSkill.id)) ?? currentSkill;
      const existing = currentSkill.files?.find((candidate) => candidate.path === file.path);
      if (existing) {
        await this.updateSkillFileUseCase.execute({ id: existing.id, path: file.path, content: file.content });
        continue;
      }

      await this.createSkillFileUseCase.execute({ skillId: currentSkill.id, path: file.path, content: file.content });
    }

    const hydrated = await this.skillRepository.findById(currentSkill.id);
    const skill = hydrated ?? currentSkill;
    return {
      id: skill.id as UUID,
      name: skill.name,
      description: skill.description,
      files: (skill.files ?? []).map((file) => ({
        id: file.id,
        path: file.path,
        content: file.content,
      })),
    };
  }
}
