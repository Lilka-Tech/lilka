import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ToolEntity } from './domain/entities/tool.entity';
import { ToolService } from './domain/services/tool.service';
import { ToolRouter } from './inbound/routers/tool.router';
import { ToolAdapter } from './outbound/adapters/tool.adapter';
import { ToolRegistry } from './outbound/ports/tool.registry';
import { ToolsSeed } from './outbound/seed/tool.seed';

@Module({
  imports: [TypeOrmModule.forFeature([ToolEntity])],
  providers: [ToolRouter, ToolService, ToolsSeed, ToolAdapter, ToolRegistry],
  exports: [ToolService, ToolRegistry],
})
export class ToolsModule {}
