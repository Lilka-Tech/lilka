import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgencyEntity } from '@/server/modules/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/modules/agents/domain/entities/agent.entity';
import { AgentToolPermissionEntity } from '@/server/modules/agents/domain/entities/agent-tool-permission.entity';
import { CommandEntity } from '@/server/modules/commands/domain/entities/command.entity';
import { ModelEntity } from '@/server/modules/models/domain/entities/model.entity';
import { SkillEntity } from '@/server/modules/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/modules/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '@/server/modules/skills/domain/entities/skill-group.entity';
import { StepEntity } from '@/server/modules/steps/domain/entities/step.entity';
import { ToolEntity } from '@/server/modules/tools/domain/entities/tool.entity';
import { PackageExportService } from './domain/services/package-export.service';
import { PackageImportService } from './domain/services/package-import.service';
import { PackageValidatorService } from './domain/services/package-validator.service';
import { PackageRouter } from './inbound/routers/package.router';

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
    PackageExportService,
    PackageImportService,
    PackageValidatorService,
  ],
  exports: [PackageExportService, PackageImportService, PackageValidatorService],
})
export class PackagesModule {}
