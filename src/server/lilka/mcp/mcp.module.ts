import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisherAdapter } from '@/server/shared/common/events/event-publisher.adapter';
import { EventsModule } from '@/server/shared/common/events/events.module';
import { ToolsModule } from '../tools/tools.module';
import { EventPublisherContract } from './domain/contracts/event-publisher.contract';
import { LoggerContract } from './domain/contracts/logger.contract';
import { McpServiceContract } from './domain/contracts/mcp-service.contract';
import { McpEntity } from './domain/entities/mcp.entity';
import { McpRepository } from './domain/repositories/mcp.repository';
import { McpRegistry } from './domain/services/mcp.registry';
import { McpService } from './domain/services/mcp.service';
import { McpRouter } from './inbound/routers/mcp.router';
import { LoggerAdapter } from './outbound/adapters/logger.adapter';
import { McpAdapter } from './outbound/adapters/mcp.adapter';
import { McpLifecycleAdapter } from './outbound/adapters/mcp-lifecycle.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([McpEntity]), ToolsModule, EventsModule],
  providers: [
    McpRepository,
    McpService,
    McpRegistry,
    McpRouter,
    McpLifecycleAdapter,
    McpAdapter,
    {
      provide: McpServiceContract,
      useClass: McpAdapter,
    },
    {
      provide: EventPublisherContract,
      useClass: EventPublisherAdapter,
    },
  ],
  exports: [McpService, McpServiceContract, McpRegistry],
})
export class McpModule {}
