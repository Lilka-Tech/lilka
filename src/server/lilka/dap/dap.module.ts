import { Module } from '@nestjs/common';
import { DapSessionManager } from './domain/services/dap-session.manager';
import { DapAdapter } from './outbound/adapters/dap.adapter';

@Module({
  providers: [DapSessionManager, DapAdapter],
  exports: [DapSessionManager, DapAdapter],
})
export class DapModule {}
