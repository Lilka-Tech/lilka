import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectsModule } from '../projects/projects.module';
import { ProvidersModule } from '../providers/providers.module';
import { ToolsModule } from '../tools/tools.module';
import { RecordingEntity } from './domain/entities/recording.entity';
import { RecordingRepository } from './domain/repositories/recording.repository';
import { CreateRecordingUseCase } from './domain/use-cases/create-recording.use-case';
import { DeleteRecordingUseCase } from './domain/use-cases/delete-recording.use-case';
import { QueryRecordingsUseCase } from './domain/use-cases/query-recordings.use-case';
import { RecordingFileServer } from './inbound/controllers/recording-upload.controller';
import { RecordingRouter } from './inbound/routers/recording.router';

@Module({
  imports: [TypeOrmModule.forFeature([RecordingEntity]), ProjectsModule, ProvidersModule, ToolsModule],
  providers: [RecordingRouter, RecordingRepository, CreateRecordingUseCase, QueryRecordingsUseCase, DeleteRecordingUseCase, RecordingFileServer],
  exports: [RecordingRepository, CreateRecordingUseCase, QueryRecordingsUseCase, DeleteRecordingUseCase],
})
export class RecordingsModule {}
