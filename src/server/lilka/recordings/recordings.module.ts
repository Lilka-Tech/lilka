import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RecordingEntity } from './domain/entities/recording.entity';
import { RecordingRepository } from './domain/repositories/recording.repository';
import { CreateRecordingUseCase } from './domain/use-cases/create-recording.use-case';
import { DeleteRecordingUseCase } from './domain/use-cases/delete-recording.use-case';
import { QueryRecordingsUseCase } from './domain/use-cases/query-recordings.use-case';
import { RecordingFileServer } from './inbound/controllers/recording-upload.controller';
import { RecordingRouter } from './inbound/routers/recording.router';

import { ProjectsModule } from '../projects/projects.module';

@Module({
  imports: [TypeOrmModule.forFeature([RecordingEntity]), ProjectsModule],
  providers: [RecordingRouter, RecordingRepository, CreateRecordingUseCase, QueryRecordingsUseCase, DeleteRecordingUseCase, RecordingFileServer],
  exports: [RecordingRepository, CreateRecordingUseCase, QueryRecordingsUseCase, DeleteRecordingUseCase],
})
export class RecordingsModule {}
