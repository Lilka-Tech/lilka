import { PinoLogger } from 'nestjs-pino';
import { Input, Query, Router, Subscription } from 'nestjs-trpc';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { DiffFilesInput, ListFolderEnrichedInput, SubscribeFolderChangesInput } from '../../domain/dtos/cowork.dto';
import { DiffFilesUseCase } from '../../domain/use-cases/diff-files.use-case';
import { ListFolderEnrichedUseCase } from '../../domain/use-cases/list-folder-enriched.use-case';
import { SubscribeFolderChangesUseCase } from '../../domain/use-cases/subscribe-folder-changes.use-case';
import { CoworkFormatter } from '../formatters/cowork.formatter';
import { CoworkResponseDto } from '../response-dtos/cowork.response-dto';

@Router({ alias: 'coworkRouter' })
export class CoworkRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly listFolderEnrichedUseCase: ListFolderEnrichedUseCase,
    private readonly diffFilesUseCase: DiffFilesUseCase,
    private readonly subscribeFolderChangesUseCase: SubscribeFolderChangesUseCase,
    private readonly formatter: CoworkFormatter,
  ) {}

  @Query({
    input: ListFolderEnrichedInput,
    output: CoworkResponseDto.ListFolderEnrichedResponse,
  })
  async listFolderEnriched(@Input() input: { path: string }) {
    const [result, error] = await ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(input)}`, async () => {
      const [folder, err] = await this.listFolderEnrichedUseCase.execute(input);
      if (err) throw err;
      if (!folder) throw new Error('ListFolderEnrichedUseCase returned no folder');
      return this.formatter.toListFolderEnrichedResponse(folder);
    });

    if (error) throw error;
    return result;
  }

  @Query({
    input: DiffFilesInput,
    output: CoworkResponseDto.DiffFilesResponse,
  })
  async diffFiles(@Input() input: { pathA: string; pathB: string }) {
    const [result, error] = await ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(input)}`, async () => {
      const [diff, err] = await this.diffFilesUseCase.execute(input);
      if (err) throw err;
      if (!diff) throw new Error('DiffFilesUseCase returned no diff');
      return this.formatter.toDiffFilesResponse(diff);
    });

    if (error) throw error;
    return result;
  }

  @Subscription({
    input: SubscribeFolderChangesInput,
    output: CoworkResponseDto.FolderChangeEvent,
  })
  async *subscribeFolderChanges(@Input() input: { path: string }) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    try {
      yield* this.subscribeFolderChangesUseCase.execute(input.path);
      this.logger.info('completed');
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
