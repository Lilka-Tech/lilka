import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Query, Router } from 'nestjs-trpc';
import { GetGitStatusUseCase } from '../../domain/use-cases/get-git-status.use-case';
import { GetWorkspaceGitStatusUseCase } from '../../domain/use-cases/get-workspace-git-status.use-case';
import { type StatusInput, StatusInputSchema, StatusResponseSchema } from '../dtos/git-status.dto';

@Router()
export class GitStatusRouter {
  constructor(
    @InjectPinoLogger(GitStatusRouter.name)
    private readonly logger: PinoLogger,
    private readonly getGitStatusUseCase: GetGitStatusUseCase,
    private readonly getWorkspaceGitStatusUseCase: GetWorkspaceGitStatusUseCase,
  ) {}

  @Query({
    input: StatusInputSchema,
    output: StatusResponseSchema,
  })
  async queryGitStatus(@Input() data: StatusInput) {
    this.logger.info('Querying git status');

    return await this.getGitStatusUseCase.execute(data);
  }

  @Query({
    input: StatusInputSchema,
    output: StatusResponseSchema,
  })
  async queryWorkspaceGitStatus(@Input() data: StatusInput) {
    this.logger.info('Querying workspace git status');

    return await this.getWorkspaceGitStatusUseCase.execute(data);
  }
}
