import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { ToolCallPermissionEntity } from './domain/entities/tool-call-permission.entity';
import { ToolCallPermissionRepository } from './domain/repositories/tool-call-permission.repository';
import { GiveToolCallPermissionUseCase } from './domain/use-cases/give-tool-call-permission.use-case';
import { RemoveToolCallPermissionUseCase } from './domain/use-cases/remove-tool-call-permission.use-case';
import { ToolCallPermissionRouter } from './inbound/routers/tool-call-permission.router';

import { ToolCallPermissionRepositoryAdapter } from './outbound/adapters/tool-call-permission.repository.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([ToolCallPermissionEntity, AgentEntity]), ToolsModule],
  providers: [
    { provide: ToolCallPermissionRepository, useClass: ToolCallPermissionRepositoryAdapter },
    GiveToolCallPermissionUseCase,
    RemoveToolCallPermissionUseCase,
    ToolCallPermissionRouter,
  ],
  exports: [TypeOrmModule, GiveToolCallPermissionUseCase, RemoveToolCallPermissionUseCase],
})
export class ToolCallPermissionsModule {}
