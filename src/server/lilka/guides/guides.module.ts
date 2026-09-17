import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgentEntity } from '../agents/domain/entities/agent.entity';
import { ProjectEntity } from '../projects/domain/entities/project.entity';
import { ToolsModule } from '../tools/tools.module';
import { GuideService } from './application/guide.service';
import { GuideResolverService } from './application/guide-resolver.service';
import { AgentGuideBindingEntity } from './domain/entities/agent-guide-binding.entity';
import { GuideEntity } from './domain/entities/guide.entity';
import { GuideReadEntity } from './domain/entities/guide-read.entity';
import { GuideRevisionEntity } from './domain/entities/guide-revision.entity';
import { GuideRouter } from './inbound/guide.router';
import { GuideTools } from './outbound/guide.tools';
import { GuideMigrationSeed } from './outbound/guide-migration.seed';

@Module({
  imports: [TypeOrmModule.forFeature([GuideEntity, GuideReadEntity, GuideRevisionEntity, AgentGuideBindingEntity, ProjectEntity, AgentEntity]), ToolsModule],
  providers: [GuideService, GuideResolverService, GuideRouter, GuideMigrationSeed, GuideTools],
  exports: [GuideService, GuideResolverService],
})
export class GuidesModule {}
