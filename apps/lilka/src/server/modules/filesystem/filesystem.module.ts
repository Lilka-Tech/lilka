import { Module } from '@nestjs/common';
import { FilesystemService } from './domain/services/filesystem.service';
import { FilesystemRouter } from './inbound/routers/filesystem.router';

@Module({
  providers: [FilesystemRouter, FilesystemService],
  exports: [FilesystemService],
})
export class FilesystemModule {}
