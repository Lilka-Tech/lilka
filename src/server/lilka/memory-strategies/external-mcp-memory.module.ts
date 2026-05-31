import { Module } from '@nestjs/common';
import { McpsModule } from '../mcps/mcps.module';
import { ExternalMcpMemoryProvisioningService } from './domain/services/external-mcp-memory-provisioning.service';

@Module({
  imports: [McpsModule],
  providers: [ExternalMcpMemoryProvisioningService],
  exports: [ExternalMcpMemoryProvisioningService],
})
export class ExternalMcpMemoryModule {}
