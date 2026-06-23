import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BoardTaskLifecycleContract } from '../tasks/domain/contracts/board-task-lifecycle.contract';
import { TasksModule } from '../tasks/tasks.module';
import { BoardTaskEntity } from './domain/entities/board-task.entity';
import { BoardTaskRepository } from './domain/repositories/board-task.repository';
import { CreateBoardTaskUseCase } from './domain/use-cases/create-board-task.use-case';
import { DispatchBoardTaskUseCase } from './domain/use-cases/dispatch-board-task.use-case';
import { QueryBoardTasksByProjectUseCase } from './domain/use-cases/query-board-tasks-by-project.use-case';
import { UpdateBoardTaskStatusUseCase } from './domain/use-cases/update-board-task-status.use-case';
import { BoardTaskRouter } from './inbound/routers/board-task.router';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([BoardTaskEntity]), TasksModule],
  providers: [
    BoardTaskRouter,
    BoardTaskRepository,
    CreateBoardTaskUseCase,
    QueryBoardTasksByProjectUseCase,
    UpdateBoardTaskStatusUseCase,
    DispatchBoardTaskUseCase,
    { provide: BoardTaskLifecycleContract, useExisting: BoardTaskRepository },
  ],
  exports: [BoardTaskRepository, CreateBoardTaskUseCase, BoardTaskLifecycleContract],
})
export class BoardTasksModule {}
