import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Options, type ProcedureOptions, Query, Router, Subscription } from 'nestjs-trpc';
import type { FilesystemWatcherEntity } from '../../../../domain/filesystem-watcher/entities/filesystem-watcher.entity';
import { CreateWatcherUseCase } from '../../../../domain/filesystem-watcher/use-cases/create-watcher.use-case';
import { DeleteWatcherUseCase } from '../../../../domain/filesystem-watcher/use-cases/delete-watcher.use-case';
import { QueryWatcherByIdUseCase } from '../../../../domain/filesystem-watcher/use-cases/query-watcher-by-id.use-case';
import { QueryWatchersUseCase } from '../../../../domain/filesystem-watcher/use-cases/query-watchers.use-case';
import { SubscribeFolderChangesUseCase } from '../../../../domain/filesystem-watcher/use-cases/sync-watch-folder.use-case';
import { UpdateWatcherUseCase } from '../../../../domain/filesystem-watcher/use-cases/update-watcher.use-case';
import type {
  CreateWatcherInput,
  DeleteWatcherInput,
  QueryWatcherByIdInput,
  SubscribeFolderChangesInput,
  UpdateWatcherInput,
} from '../dtos/filesystem-watcher.dto';
import {
  CreateWatcherSchema,
  DeleteWatcherSchema,
  FilesystemWatcherListResponseSchema,
  FilesystemWatcherResponseSchema,
  QueryWatcherByIdSchema,
  SubscribeFolderChangesSchema,
  UpdateWatcherSchema,
} from '../dtos/filesystem-watcher.dto';

@Router()
export class FilesystemWatcherRouter {
  constructor(
    @InjectPinoLogger(FilesystemWatcherRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryWatchersUseCase: QueryWatchersUseCase,
    private readonly queryWatcherByIdUseCase: QueryWatcherByIdUseCase,
    private readonly createWatcherUseCase: CreateWatcherUseCase,
    private readonly updateWatcherUseCase: UpdateWatcherUseCase,
    private readonly deleteWatcherUseCase: DeleteWatcherUseCase,
    private readonly subscribeFolderChangesUseCase: SubscribeFolderChangesUseCase,
  ) {}

  @Query({
    output: FilesystemWatcherListResponseSchema,
  })
  async queryWatchers(): Promise<FilesystemWatcherEntity[]> {
    this.logger.info('Querying filesystem watchers');

    return await this.queryWatchersUseCase.execute();
  }

  @Query({
    input: QueryWatcherByIdSchema,
    output: FilesystemWatcherResponseSchema,
  })
  async queryWatcherById(@Input() data: QueryWatcherByIdInput): Promise<FilesystemWatcherEntity> {
    this.logger.info(`Querying filesystem watcher with id ${data.id}`);

    return await this.queryWatcherByIdUseCase.execute(data.id);
  }

  @Mutation({
    input: CreateWatcherSchema,
    output: FilesystemWatcherResponseSchema,
  })
  async createWatcher(@Input() data: CreateWatcherInput): Promise<FilesystemWatcherEntity> {
    this.logger.info(`Creating filesystem watcher for agency ${data.agencyId}`);

    const { agencyId, ...payload } = data;

    return await this.createWatcherUseCase.execute({
      ...payload,
      agency: { id: agencyId },
    });
  }

  @Mutation({
    input: UpdateWatcherSchema,
    output: FilesystemWatcherResponseSchema,
  })
  async updateWatcher(@Input() data: UpdateWatcherInput): Promise<FilesystemWatcherEntity> {
    this.logger.info(`Updating filesystem watcher with id ${data.id}`);

    const { id, ...payload } = data;

    return await this.updateWatcherUseCase.execute(id, payload);
  }

  @Mutation({
    input: DeleteWatcherSchema,
    output: FilesystemWatcherResponseSchema,
  })
  async deleteWatcher(@Input() data: DeleteWatcherInput): Promise<FilesystemWatcherEntity> {
    this.logger.info(`Deleting filesystem watcher with id ${data.id}`);

    return await this.deleteWatcherUseCase.execute(data.id);
  }

  @Subscription({
    input: SubscribeFolderChangesSchema,
  })
  async *subscribeFolderChanges(@Input() input: SubscribeFolderChangesInput, @Options() options: ProcedureOptions) {
    this.logger.info(`Subscribing folder changes for path ${input.path}`);

    for await (const changedPaths of this.subscribeFolderChangesUseCase.execute(input.path, options.signal, {
      recursive: input.recursive ?? false,
      projectRoot: input.projectRoot,
    })) {
      yield { changedPaths };
    }
  }
}
