import { Inject, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SkillPackageMapperContract } from '../contracts/skill-package-mapper.contract';
import { PackagesRepository } from '../repositories/packages.repository';
import type { LilkaPackage } from '../types/package.types';

@Injectable()
export class ExportSkillUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly packagesRepository: PackagesRepository,
    @Inject(SkillPackageMapperContract)
    private readonly skillPackageMapper: SkillPackageMapperContract,
  ) {
    this.logger.setContext(ExportSkillUseCase.name);
  }

  async execute(id: string): Promise<LilkaPackage> {
    this.logger.info(`Exporting skill ${id}`);
    const skill = await this.packagesRepository.findSkillForExport(id);

    if (!skill) throw new Error(`Skill '${id}' not found`);

    return {
      version: '1.0',
      type: 'skill',
      exportedAt: new Date(),
      skill: this.skillPackageMapper.toPackageSkill(skill),
      agents: [],
      skills: [],
      commands: [],
    };
  }
}
