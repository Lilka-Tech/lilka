import { Module } from '@nestjs/common';
import { EventPublisherAdapter } from '@/server/shared/common/events/event-publisher.adapter';
import { EventsModule } from '@/server/shared/common/events/events.module';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { FilesystemServiceContract } from './domain/contracts/filesystem-service.contract';
import { LoggerContract } from './domain/contracts/logger.contract';
import { FileValidationService } from './domain/services/file-validation.service';
import { FilesystemService } from './domain/services/filesystem.service';
import { FilesystemRouter } from './inbound/routers/filesystem.router';
import { FilesystemAdapter } from './outbound/adapters/filesystem.adapter';
import { LoggerAdapter } from './outbound/adapters/logger.adapter';

@Module({
  imports: [EventsModule],
  providers: [
    FilesystemRouter,
    FilesystemService,
    FileValidationService,
    FilesystemAdapter,
    {
      provide: FilesystemServiceContract,
      useClass: FilesystemAdapter,
    },
    {
      provide: EventPublisherContract,
      useClass: EventPublisherAdapter,
    },
  ],
  exports: [FilesystemService, FilesystemServiceContract, FileValidationService],
})
export class FilesystemModule {}
