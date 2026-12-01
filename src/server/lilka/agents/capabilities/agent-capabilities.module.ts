import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GiveToolCallPermissionUseCase } from '@/server/lilka/agents/capabilities/application/use-cases/give-tool-call-permission.use-case';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { ToolCallPermissionEntity } from './domain/entities/tool-call-permission.entity';
import { ToolCallPermissionRepository } from './domain/repositories/tool-call-permission.repository';
import { RemoveToolCallPermissionUseCase } from './domain/use-cases/remove-tool-call-permission.use-case';

import { ToolCallPermissionRepositoryAdapter } from './outbound/adapters/tool-call-permission.repository.adapter';

@Module({
  imports: [TypeOrmModule.forFeature([ToolCallPermissionEntity, AgentEntity, SkillEntity]), ToolsModule],
  providers: [
    { provide: ToolCallPermissionRepository, useClass: ToolCallPermissionRepositoryAdapter },
    GiveToolCallPermissionUseCase,
    RemoveToolCallPermissionUseCase,
  ],
  exports: [TypeOrmModule, GiveToolCallPermissionUseCase, RemoveToolCallPermissionUseCase],
})
export class AgentCapabilitiesModule {}
