import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { SkillContract } from '../../domain/contracts/skill.contract';
import type { SkillSnapshot } from '../../domain/dtos/messages.dto';

@Injectable()
export class SkillAdapter implements SkillContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly querySkillsUseCase: QuerySkillsUseCase,
  ) {}

  async querySkills(): Promise<Result<SkillSnapshot[]>> {
    this.logger.info('input={}');
    try {
      const [skills, queryError] = await this.querySkillsUseCase.execute();
      if (queryError || !skills) {
        const error = queryError ?? new Error('Failed to query skills');
        this.logger.error(`error=${error.message}`);
        return ResultHelper.fail(error);
      }
      const result = skills.map((skill) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        files: skill.files?.map((file) => ({
          id: file.id,
          path: file.path,
          content: file.content,
        })),
      }));
      this.logger.info('completed');
      return ResultHelper.ok(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }
}
