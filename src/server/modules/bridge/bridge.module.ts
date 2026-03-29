import { Global, Module } from '@nestjs/common';
import { AgencyExecutionBridge } from './domain/services/agency-execution.bridge';
import { WorkspaceDataBridge } from './domain/services/workspace-data.bridge';

@Global()
@Module({
  providers: [AgencyExecutionBridge, WorkspaceDataBridge],
  exports: [AgencyExecutionBridge, WorkspaceDataBridge],
})
export class BridgeModule {}
