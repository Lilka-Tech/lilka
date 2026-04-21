import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AttachmentEntity } from './domain/entities/attachment.entity';
import { AttachmentRepository } from './domain/repositories/attachment.repository';
import { UploadAttachmentUseCase } from './domain/use-cases/upload-attachment.use-case';
import { AttachmentRouter } from './inbound/routers/attachment.router';

@Module({
  imports: [TypeOrmModule.forFeature([AttachmentEntity])],
  providers: [AttachmentRouter, AttachmentRepository, UploadAttachmentUseCase],
  exports: [UploadAttachmentUseCase, AttachmentRepository],
})
export class AttachmentsModule {}
