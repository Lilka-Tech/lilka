import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ToolsModule } from '../tools/tools.module';
import { McpEntity } from './domain/entities/mcp.entity';
import { McpRegistry } from './domain/services/mcp.registry';
import { McpService } from './domain/services/mcp.service';
import { McpRouter } from './inbound/routers/mcp.router';

@Module({
  imports: [TypeOrmModule.forFeature([McpEntity]), ToolsModule],
  providers: [McpService, McpRegistry, McpRouter],
  exports: [McpService, McpRegistry],
})
export class McpModule {}
