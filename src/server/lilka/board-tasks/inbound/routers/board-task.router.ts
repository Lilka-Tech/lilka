import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { BoardTaskStatus } from '@/server/shared/enums/board/board-task-status.enum';
import { CreateBoardTaskUseCase } from '../../domain/use-cases/create-board-task.use-case';
import { DispatchBoardTaskUseCase } from '../../domain/use-cases/dispatch-board-task.use-case';
import { QueryBoardTasksByProjectUseCase } from '../../domain/use-cases/query-board-tasks-by-project.use-case';
import { UpdateBoardTaskStatusUseCase } from '../../domain/use-cases/update-board-task-status.use-case';

const ListByProjectInput = z.object({ projectId: z.string().uuid() });
const CreateInput = z.object({
  projectId: z.string().uuid(),
  title: z.string().min(1),
  description: z.string().nullish(),
  suggestedAgencyId: z.string().uuid().nullish(),
});
const UpdateStatusInput = z.object({ id: z.string().uuid(), status: z.nativeEnum(BoardTaskStatus) });
const DispatchInput = z.object({ id: z.string().uuid(), agencyId: z.string().uuid() });

const BoardTaskSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  status: z.nativeEnum(BoardTaskStatus),
  suggestedAgencyId: z.string().nullable(),
  executionTaskId: z.string().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

const BoardTaskListSchema = z.array(BoardTaskSchema);
const DispatchResponseSchema = z.object({ taskId: z.string() });

@Router()
export class BoardTaskRouter {
  constructor(
    @InjectPinoLogger(BoardTaskRouter.name) readonly _logger: PinoLogger,
    private readonly createUseCase: CreateBoardTaskUseCase,
    private readonly queryByProjectUseCase: QueryBoardTasksByProjectUseCase,
    private readonly updateStatusUseCase: UpdateBoardTaskStatusUseCase,
    private readonly dispatchUseCase: DispatchBoardTaskUseCase,
  ) {}

  @Query({ input: ListByProjectInput, output: BoardTaskListSchema })
  async listBoardTasksByProject(@Input() data: z.infer<typeof ListByProjectInput>) {
    return this.queryByProjectUseCase.execute(data.projectId);
  }

  @Mutation({ input: CreateInput, output: BoardTaskSchema })
  async createBoardTask(@Input() data: z.infer<typeof CreateInput>) {
    return this.createUseCase.execute(data);
  }

  @Mutation({ input: UpdateStatusInput, output: z.object({ success: z.boolean() }) })
  async updateBoardTaskStatus(@Input() data: z.infer<typeof UpdateStatusInput>) {
    await this.updateStatusUseCase.execute(data.id, data.status);
    return { success: true };
  }

  @Mutation({ input: DispatchInput, output: DispatchResponseSchema })
  async dispatchBoardTask(@Input() data: z.infer<typeof DispatchInput>) {
    return this.dispatchUseCase.execute(data.id, data.agencyId);
  }
}
