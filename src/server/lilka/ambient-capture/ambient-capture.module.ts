import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ModelEnginesModule } from '../models/model-engines.module';
import { ProjectsModule } from '../projects/projects.module';
import { RecordingsModule } from '../recordings/recordings.module';
import { ToolsModule } from '../tools/tools.module';
import { TriggersModule } from '../triggers/triggers.module';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { AmbientEventsService } from './application/services/ambient-events.service';
import { AmbientRetentionService } from './application/services/ambient-retention.service';
import { AmbientSearchService } from './application/services/ambient-search.service';
import { AmbientSettingsService } from './application/services/ambient-settings.service';
import { AnnotatedCaptureService } from './application/services/annotated-capture.service';
import { DictationOrchestratorService } from './application/services/dictation-orchestrator.service';
import { MeetingOrchestratorService } from './application/services/meeting-orchestrator.service';
import { TranscriptCleanupService } from './application/services/transcript-cleanup.service';
import { AnnotatedCaptureEntity } from './domain/entities/annotated-capture.entity';
import { DictationHistoryEntity } from './domain/entities/dictation-history.entity';
import { AmbientCaptureRepository } from './domain/repositories/ambient-capture.repository';
import { AmbientCaptureHttpController } from './inbound/controllers/ambient-capture.controller';
import { AmbientCaptureRouter } from './inbound/routers/ambient-capture.router';

@Module({
  imports: [
    TypeOrmModule.forFeature([DictationHistoryEntity, AnnotatedCaptureEntity]),
    UserSettingsModule,
    ModelEnginesModule,
    ToolsModule,
    ProjectsModule,
    RecordingsModule,
    TriggersModule,
  ],
  providers: [
    AmbientCaptureRepository,
    AmbientEventsService,
    AmbientSettingsService,
    TranscriptCleanupService,
    DictationOrchestratorService,
    AnnotatedCaptureService,
    MeetingOrchestratorService,
    AmbientSearchService,
    AmbientRetentionService,
    AmbientCaptureHttpController,
    AmbientCaptureRouter,
  ],
  exports: [AmbientEventsService, TranscriptCleanupService],
})
export class AmbientCaptureModule {}
