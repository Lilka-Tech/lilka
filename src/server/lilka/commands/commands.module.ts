import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CopyCommandToProjectUseCase } from '@/server/lilka/commands/application/use-cases/copy-command-to-project.use-case';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { CommandEntity } from './domain/entities/command.entity';
import { CommandRepository } from './domain/repositories/command.repository';
import { CreateCommandUseCase } from './domain/use-cases/create-command.use-case';
import { DeleteCommandUseCase } from './domain/use-cases/delete-command.use-case';
import { QueryCommandByIdUseCase } from './domain/use-cases/query-command-by-id.use-case';
import { QueryCommandsUseCase } from './domain/use-cases/query-commands.use-case';
import { UpdateCommandUseCase } from './domain/use-cases/update-command.use-case';
import { CommandRouter } from './inbound/routers/command.router';

@Module({
  imports: [TypeOrmModule.forFeature([CommandEntity, ProjectEntity]), forwardRef(() => ProjectsModule)],
  providers: [
    CommandRouter,
    CommandRepository,
    QueryCommandsUseCase,
    QueryCommandByIdUseCase,
    CreateCommandUseCase,
    UpdateCommandUseCase,
    DeleteCommandUseCase,
    CopyCommandToProjectUseCase,
  ],
  exports: [
    UpdateCommandUseCase,
    DeleteCommandUseCase,
    CommandRepository,
    QueryCommandsUseCase,
    QueryCommandByIdUseCase,
    CreateCommandUseCase,
    CopyCommandToProjectUseCase,
  ],
})
export class CommandsModule {}
