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
import { AgencyPackageMapperContract } from './domain/contracts/agency-package-mapper.contract';
import { AgentPackageMapperContract } from './domain/contracts/agent-package-mapper.contract';
import { PackageImportMapperContract } from './domain/contracts/package-import-mapper.contract';
import { PackageServiceContract } from './domain/contracts/package-service.contract';
import { SkillPackageMapperContract } from './domain/contracts/skill-package-mapper.contract';
import { PackageRepository } from './domain/repositories/package.repository';
import { NameResolverService } from './domain/services/name-resolver.service';
import { PackageValidatorService } from './domain/services/package-validator.service';
import { ExportAgencyUseCase } from './domain/use-cases/export-agency.use-case';
import { ExportAgentUseCase } from './domain/use-cases/export-agent.use-case';
import { ExportSkillUseCase } from './domain/use-cases/export-skill.use-case';
import { ImportPackageUseCase } from './domain/use-cases/import-package.use-case';
import { PackageFormatter } from './inbound/formatters/package.formatter';
import { PackageRouter } from './inbound/routers/package.router';
import { PackageAdapter } from './outbound/adapters/package.adapter';
import { AgencyPackageMapper } from './outbound/mappers/agency-package.mapper';
import { AgentPackageMapper } from './outbound/mappers/agent-package.mapper';
import { PackageImportMapper } from './outbound/mappers/package-import.mapper';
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
    PackageImportMapper,
    PackageAdapter,
    {
      provide: PackageImportMapperContract,
      useClass: PackageImportMapper,
    },
    {
      provide: PackageServiceContract,
      useClass: PackageAdapter,
    },
    {
      provide: AgencyPackageMapperContract,
      useClass: AgencyPackageMapper,
    },
    {
      provide: AgentPackageMapperContract,
      useClass: AgentPackageMapper,
    },
    {
      provide: SkillPackageMapperContract,
      useClass: SkillPackageMapper,
    },
  ],
  exports: [ExportAgencyUseCase, ExportAgentUseCase, ExportSkillUseCase, ImportPackageUseCase, PackageValidatorService, PackageServiceContract],
})
export class PackagesModule {}
