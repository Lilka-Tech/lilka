import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentToolPermissionEntity } from '@/server/lilka/agents/domain/entities/agent-tool-permission.entity';
import { CommandEntity } from '@/server/lilka/commands/domain/entities/command.entity';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '@/server/lilka/skills/domain/entities/skill-group.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { AgencyImporterContract } from './domain/contracts/agency-importer.contract';
import { AgencyPackageMapperContract } from './domain/contracts/agency-package-mapper.contract';
import { AgentImporterContract } from './domain/contracts/agent-importer.contract';
import { AgentPackageMapperContract } from './domain/contracts/agent-package-mapper.contract';
import { CommandImporterContract } from './domain/contracts/command-importer.contract';
import { PackageServiceContract } from './domain/contracts/package-service.contract';
import { SkillImporterContract } from './domain/contracts/skill-importer.contract';
import { SkillPackageMapperContract } from './domain/contracts/skill-package-mapper.contract';
import { StepImporterContract } from './domain/contracts/step-importer.contract';
import { PackageRepository } from './domain/repositories/package.repository';
import { NameResolverService } from './domain/services/name-resolver.service';
import { PackageValidatorService } from './domain/services/package-validator.service';
import { ExportAgencyUseCase } from './domain/use-cases/export-agency.use-case';
import { ExportAgentUseCase } from './domain/use-cases/export-agent.use-case';
import { ExportSkillUseCase } from './domain/use-cases/export-skill.use-case';
import { ImportPackageUseCase } from './domain/use-cases/import-package.use-case';
import { PackageFormatter } from './inbound/formatters/package.formatter';
import { PackageRouter } from './inbound/routers/package.router';
import { AgencyImporterAdapter } from './outbound/adapters/agency-importer.adapter';
import { AgentImporterAdapter } from './outbound/adapters/agent-importer.adapter';
import { CommandImporterAdapter } from './outbound/adapters/command-importer.adapter';
import { PackageAdapter } from './outbound/adapters/package.adapter';
import { SkillImporterAdapter } from './outbound/adapters/skill-importer.adapter';
import { StepImporterAdapter } from './outbound/adapters/step-importer.adapter';
import { AgencyPackageMapper } from './outbound/mappers/agency-package.mapper';
import { AgentPackageMapper } from './outbound/mappers/agent-package.mapper';
import { SkillPackageMapper } from './outbound/mappers/skill-package.mapper';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AgencyEntity,
      AgentEntity,
      AgentToolPermissionEntity,
      CommandEntity,
      ModelEntity,
      SkillEntity,
      SkillFileEntity,
      SkillGroupEntity,
      StepEntity,
      ToolEntity,
    ]),
  ],
  providers: [
    PackageRouter,
    PackageFormatter,
    PackageRepository,
    ExportAgencyUseCase,
    ExportAgentUseCase,
    ExportSkillUseCase,
    ImportPackageUseCase,
    PackageValidatorService,
    NameResolverService,
    AgencyPackageMapper,
    AgentPackageMapper,
    SkillPackageMapper,
    PackageAdapter,
    SkillImporterAdapter,
    AgentImporterAdapter,
    CommandImporterAdapter,
    AgencyImporterAdapter,
    StepImporterAdapter,
    { provide: PackageServiceContract, useClass: PackageAdapter },
    { provide: AgencyPackageMapperContract, useClass: AgencyPackageMapper },
    { provide: AgentPackageMapperContract, useClass: AgentPackageMapper },
    { provide: SkillPackageMapperContract, useClass: SkillPackageMapper },
    { provide: SkillImporterContract, useClass: SkillImporterAdapter },
    { provide: AgentImporterContract, useClass: AgentImporterAdapter },
    { provide: CommandImporterContract, useClass: CommandImporterAdapter },
    { provide: AgencyImporterContract, useClass: AgencyImporterAdapter },
    { provide: StepImporterContract, useClass: StepImporterAdapter },
  ],
  exports: [ExportAgencyUseCase, ExportAgentUseCase, ExportSkillUseCase, ImportPackageUseCase, PackageValidatorService, PackageServiceContract],
})
export class PackagesModule {}
