import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ExecutionModule } from '../execution/execution.module';
import { MessagesModule } from '../messages/messages.module';
import { CommandEntity } from './domain/entities/command.entity';
import { CommandWorkspaceRegistrar } from './domain/adapters/workspace-data.registrar';
import { CommandService } from './domain/services/command.service';
import { CommandRouter } from './inbound/routers/command.router';

@Module({
  imports: [TypeOrmModule.forFeature([CommandEntity]), MessagesModule, ExecutionModule],

  providers: [CommandRouter, CommandService, CommandWorkspaceRegistrar],
  exports: [CommandService],
})
export class CommandsModule {}
