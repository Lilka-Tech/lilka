import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserProfileEntity } from '../user-profile/domain/entities/user-profile.entity';
import { UserProfileQueryContract } from './domain/contracts/user-profile-query.contract';
import { AttachmentEntity } from './domain/entities/attachment.entity';
import { AttachmentRepository } from './domain/repositories/attachment.repository';
import { AttachmentReaderService } from './domain/services/attachment-reader.service';
import { UploadAttachmentUseCase } from './domain/use-cases/upload-attachment.use-case';
import { AttachmentRouter } from './inbound/routers/attachment.router';
import { UserProfileQueryAdapter } from './outbound/adapters/user-profile-query.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([AttachmentEntity, UserProfileEntity])],
  providers: [
    AttachmentRouter,
    AttachmentRepository,
    AttachmentReaderService,
    UploadAttachmentUseCase,
    UserProfileQueryAdapter,
    {
      provide: UserProfileQueryContract,
      useClass: UserProfileQueryAdapter,
    },
  ],
  exports: [UploadAttachmentUseCase, AttachmentRepository, AttachmentReaderService],
})
export class AttachmentsModule {}
