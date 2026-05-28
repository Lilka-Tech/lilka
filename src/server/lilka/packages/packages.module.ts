import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { ModelsModule } from '@/server/lilka/models/models.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionsModule } from '@/server/lilka/tool-call-permissions/tool-call-permissions.module';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { AgencyImporterContract } from './domain/contracts/agency-importer.contract';
import { AgentImporterContract } from './domain/contracts/agent-importer.contract';
import { CommandImporterContract } from './domain/contracts/command-importer.contract';
import { PackageBuilderContract } from './domain/contracts/package-builder.contract';
import { PackageResourceContract } from './domain/contracts/package-resource.contract';
import { SkillImporterContract } from './domain/contracts/skill-importer.contract';
import { StepImporterContract } from './domain/contracts/step-importer.contract';
import { NameResolverService } from './domain/services/name-resolver.service';
import { PackageValidatorService } from './domain/services/package-validator.service';
import { ExportAgencyUseCase } from './domain/use-cases/export-agency.use-case';
import { ExportAgentUseCase } from './domain/use-cases/export-agent.use-case';
import { ExportSkillUseCase } from './domain/use-cases/export-skill.use-case';
import { ImportPackageUseCase } from './domain/use-cases/import-package.use-case';
import { PackageRouter } from './inbound/routers/package.router';
import { AgencyImporterAdapter } from './outbound/adapters/agency-importer.adapter';
import { AgentImporterAdapter } from './outbound/adapters/agent-importer.adapter';
import { CommandImporterAdapter } from './outbound/adapters/command-importer.adapter';
import { PackageBuilderAdapter } from './outbound/adapters/package-builder.adapter';
import { PackageResourceAdapter } from './outbound/adapters/package-resource.adapter';
import { SkillImporterAdapter } from './outbound/adapters/skill-importer.adapter';
import { StepImporterAdapter } from './outbound/adapters/step-importer.adapter';
import { AgencyPackageMapper } from './outbound/mappers/agency-package.mapper';
import { AgentPackageMapper } from './outbound/mappers/agent-package.mapper';
import { SkillPackageMapper } from './outbound/mappers/skill-package.mapper';

@Module({
  imports: [
    TypeOrmModule.forFeature([ToolCallPermissionEntity]),
    AgencyModule,
    AgentsModule,
    CommandsModule,
    ModelsModule,
    SkillsModule,
    StepsModule,
    ToolCallPermissionsModule,
    ToolsModule,
  ],
  providers: [
    PackageRouter,
    PackageResourceAdapter,
    ExportAgencyUseCase,
    ExportAgentUseCase,
    ExportSkillUseCase,
    ImportPackageUseCase,
    PackageValidatorService,
    NameResolverService,
    AgencyPackageMapper,
    AgentPackageMapper,
    SkillPackageMapper,
    PackageBuilderAdapter,
    SkillImporterAdapter,
    AgentImporterAdapter,
    CommandImporterAdapter,
    AgencyImporterAdapter,
    StepImporterAdapter,
    { provide: PackageBuilderContract, useClass: PackageBuilderAdapter },
    { provide: PackageResourceContract, useClass: PackageResourceAdapter },
    { provide: SkillImporterContract, useClass: SkillImporterAdapter },
    { provide: AgentImporterContract, useClass: AgentImporterAdapter },
    { provide: CommandImporterContract, useClass: CommandImporterAdapter },
    { provide: AgencyImporterContract, useClass: AgencyImporterAdapter },
    { provide: StepImporterContract, useClass: StepImporterAdapter },
  ],
  exports: [ExportAgencyUseCase, ExportAgentUseCase, ExportSkillUseCase, ImportPackageUseCase, PackageValidatorService],
})
export class PackagesModule {}
