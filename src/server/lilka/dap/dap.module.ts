import { Module } from '@nestjs/common';
import { DapFactory } from './domain/contracts/dap.factory';
import { DapSessionManager } from './domain/services/dap-session.manager';
import { DapAdapter } from './outbound/adapters/dap.adapter';
import { DapFactoryAdapter } from './outbound/adapters/dap-factory.adapter';

@Module({
  providers: [DapSessionManager, DapAdapter, { provide: DapFactory, useClass: DapFactoryAdapter }],
  exports: [DapSessionManager, DapAdapter],
})
export class DapModule {}
