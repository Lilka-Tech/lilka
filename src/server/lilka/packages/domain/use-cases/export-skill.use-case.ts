import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SkillPackageMapperContract } from '../contracts/skill-package-mapper.contract';
import { PackageRepository } from '../repositories/package.repository';
import type { LilkaPackage } from '../types/package.types';

@Injectable()
export class ExportSkillUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly packagesRepository: PackageRepository,
    @Inject(SkillPackageMapperContract)
    private readonly skillPackageMapper: SkillPackageMapperContract,
  ) {}

  async execute(id: string): Promise<LilkaPackage> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const skill = await this.packagesRepository.findSkillForExport(id);

      if (!skill) {
        this.logger.error(`error=Skill '${id}' not found`);
        throw new Error(`Skill '${id}' not found`);
      }

      const result = {
        version: '1.0' as const,
        type: 'skill' as const,
        exportedAt: new Date(),
        skill: this.skillPackageMapper.toPackageSkill(skill),
        agents: [] as never[],
        skills: [] as never[],
        commands: [] as never[],
      };
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
