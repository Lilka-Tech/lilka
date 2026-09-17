import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgentEntity } from '../agents/domain/entities/agent.entity';
import { HarnessModule } from '../harness/harness.module';
import { ProjectEntity } from '../projects/domain/entities/project.entity';
import { ToolsModule } from '../tools/tools.module';
import { GuideService } from './application/guide.service';
import { GuideResolverService } from './application/guide-resolver.service';
import { GuideTypeService } from './application/guide-type.service';
import { AgentGuideBindingEntity } from './domain/entities/agent-guide-binding.entity';
import { GuideEntity } from './domain/entities/guide.entity';
import { GuideReadEntity } from './domain/entities/guide-read.entity';
import { GuideRevisionEntity } from './domain/entities/guide-revision.entity';
import { GuideTypeEntity } from './domain/entities/guide-type.entity';
import { GuideRouter } from './inbound/guide.router';
import { GuideTools } from './outbound/guide.tools';
import { GuideMigrationSeed } from './outbound/guide-migration.seed';

@Module({
  imports: [
    HarnessModule,
    TypeOrmModule.forFeature([GuideEntity, GuideReadEntity, GuideRevisionEntity, GuideTypeEntity, AgentGuideBindingEntity, ProjectEntity, AgentEntity]),
    ToolsModule,
  ],
  providers: [GuideService, GuideTypeService, GuideResolverService, GuideRouter, GuideMigrationSeed, GuideTools],
  exports: [GuideService, GuideResolverService],
})
export class GuidesModule {}
