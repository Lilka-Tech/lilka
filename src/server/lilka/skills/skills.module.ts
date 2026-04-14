import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisherAdapter } from '@/server/shared/common/events/event-publisher.adapter';
import { EventsModule } from '@/server/shared/common/events/events.module';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { LoggerContract } from './domain/contracts/logger.contract';
import { SkillExecutionContract } from './domain/contracts/skill-execution.contract';
import { SkillServiceContract } from './domain/contracts/skill-service.contract';
import { SkillEntity } from './domain/entities/skill.entity';
import { SkillFileEntity } from './domain/entities/skill-file.entity';
import { SkillGroupEntity } from './domain/entities/skill-group.entity';
import { SkillRepositoryService } from './domain/repositories/skill.repository';
import { SkillFileRepositoryService } from './domain/repositories/skill-file.repository';
import { SkillGroupRepository } from './domain/repositories/skill-group.repository';
import { SkillService } from './domain/services/skill.service';
import { SkillCliService } from './domain/services/skill-cli.service';
import { SkillFileSyncService } from './domain/services/skill-file-sync.service';
import { SkillFilesystemService } from './domain/services/skill-filesystem.service';
import { SkillGroupService } from './domain/services/skill-group.service';
import { SkillScriptService } from './domain/services/skill-script.service';
import { SkillRouter } from './inbound/routers/skill.router';
import { SkillGroupRouter } from './inbound/routers/skill-group.router';
import { LoggerAdapter } from './outbound/adapters/logger.adapter';
import { SkillAdapter } from './outbound/adapters/skill.adapter';
import { SkillsRegistry } from './outbound/adapters/skill.registry';
import { SkillBashAdapter } from './outbound/adapters/skill-bash.adapter';
import { SkillDirectoryScanner } from './outbound/adapters/skill-directory.scanner';
import { SkillFrontmatterParser } from './outbound/adapters/skill-frontmatter.parser';

@Module({
  imports: [
    TypeOrmModule.forFeature([SkillEntity, SkillFileEntity, SkillGroupEntity]),
    EventsModule,
  ],
  providers: [
    SkillService,
    SkillGroupService,
    SkillRouter,
    SkillGroupRouter,
    SkillRepositoryService,
    SkillFileRepositoryService,
    SkillGroupRepository,
    SkillCliService,
    SkillFilesystemService,
    SkillFileSyncService,
    SkillScriptService,
    SkillFrontmatterParser,
    SkillDirectoryScanner,
    SkillsRegistry,
    SkillBashAdapter,
    SkillAdapter,
    {
      provide: SkillServiceContract,
      useClass: SkillAdapter,
    },
    {
      provide: SkillExecutionContract,
      useClass: SkillBashAdapter,
    },
    {
      provide: EventPublisherContract,
      useClass: EventPublisherAdapter,
    },
    {
      provide: LoggerContract,
      useFactory: () => new LoggerAdapter('Skills'),
    },
  ],
  exports: [SkillService, SkillGroupService, SkillServiceContract, SkillExecutionContract],
})
export class SkillsModule {}
