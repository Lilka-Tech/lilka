import { Module } from '@nestjs/common';
import { LspManagerService } from './domain/services/lsp-manager.service';
import { LspRouter } from './inbound/routers/lsp.router';

@Module({
  providers: [LspRouter, LspManagerService],
  exports: [LspManagerService],
})
export class LspModule {}
