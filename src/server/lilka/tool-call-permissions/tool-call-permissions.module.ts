import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ToolCallPermissionEntity } from './domain/entities/tool-call-permission.entity';
import { ToolCallPermissionRepository } from './domain/repositories/tool-call-permission.repository';
import { GiveToolCallPermissionUseCase } from './domain/use-cases/give-tool-call-permission.use-case';
import { RemoveToolCallPermissionUseCase } from './domain/use-cases/remove-tool-call-permission.use-case';
import { ToolCallPermissionRouter } from './inbound/routers/tool-call-permission.router';

@Module({
  imports: [TypeOrmModule.forFeature([ToolCallPermissionEntity])],
  providers: [ToolCallPermissionRepository, GiveToolCallPermissionUseCase, RemoveToolCallPermissionUseCase, ToolCallPermissionRouter],
  exports: [TypeOrmModule, ToolCallPermissionRepository, GiveToolCallPermissionUseCase, RemoveToolCallPermissionUseCase],
})
export class ToolCallPermissionsModule {}
