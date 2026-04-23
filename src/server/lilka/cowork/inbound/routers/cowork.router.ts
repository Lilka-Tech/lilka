import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  ApplySuggestionsInput,
  ApplySuggestionsResponse,
  ClassifyBatchInput,
  DiffFilesInput,
  ListFolderEnrichedInput,
  MarkPathSeenInput,
} from '../../domain/dtos/cowork.dto';
import { ApplySuggestionsUseCase } from '../../domain/use-cases/apply-suggestions.use-case';
import { ClassifyBatchUseCase } from '../../domain/use-cases/classify-batch.use-case';
import { DiffFilesUseCase } from '../../domain/use-cases/diff-files.use-case';
import { ListFolderEnrichedUseCase } from '../../domain/use-cases/list-folder-enriched.use-case';
import { MarkPathSeenUseCase } from '../../domain/use-cases/mark-path-seen.use-case';
import { QuerySmartFoldersUseCase } from '../../domain/use-cases/query-smart-folders.use-case';
import { CoworkFormatter } from '../formatters/cowork.formatter';
import { CoworkResponseDto } from '../response-dtos/cowork.response-dto';

@Router({ alias: 'coworkRouter' })
export class CoworkRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly listFolderEnrichedUseCase: ListFolderEnrichedUseCase,
    private readonly classifyBatchUseCase: ClassifyBatchUseCase,
    private readonly diffFilesUseCase: DiffFilesUseCase,
    private readonly querySmartFoldersUseCase: QuerySmartFoldersUseCase,
    private readonly applySuggestionsUseCase: ApplySuggestionsUseCase,
    private readonly markPathSeenUseCase: MarkPathSeenUseCase,
    private readonly formatter: CoworkFormatter,
  ) {}

  @Query({
    input: ListFolderEnrichedInput,
    output: CoworkResponseDto.ListFolderEnrichedResponse,
  })
  async listFolderEnriched(@Input() input: { path: string; classify: boolean }) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    try {
      const folder = await this.listFolderEnrichedUseCase.execute(input);
      const result = this.formatter.toListFolderEnrichedResponse(folder);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: ClassifyBatchInput,
    output: CoworkResponseDto.ClassifyBatchResponse,
  })
  async classifyBatch(@Input() input: { files: { path: string; name: string; isDirectory: boolean; size?: number; mtime?: string; mimeHint?: string }[] }) {
    this.logger.info(`input=${JSON.stringify({ count: input.files.length })}`);
    try {
      const results = await this.classifyBatchUseCase.execute(input);
      const response = this.formatter.toClassifyBatchResponse(results);
      this.logger.info(`completed`);
      return response;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: DiffFilesInput,
    output: CoworkResponseDto.DiffFilesResponse,
  })
  async diffFiles(@Input() input: { pathA: string; pathB: string }) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    try {
      const result = await this.diffFilesUseCase.execute(input);
      const response = this.formatter.toDiffFilesResponse(result);
      this.logger.info(`completed`);
      return response;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: ApplySuggestionsInput,
    output: ApplySuggestionsResponse,
  })
  async applySuggestions(@Input() input: { picks: Array<{ path: string; kind: string }> }) {
    this.logger.info(`input=${JSON.stringify({ count: input.picks.length })}`);
    try {
      const result = await this.applySuggestionsUseCase.execute(input);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: MarkPathSeenInput,
    output: CoworkResponseDto.MarkPathSeenResponse,
  })
  async markPathSeen(@Input() input: { path: string }) {
    this.logger.info(`input=${JSON.stringify(input)}`);
    try {
      const result = await this.markPathSeenUseCase.execute(input.path);
      this.logger.info('completed');
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    output: CoworkResponseDto.SmartFoldersResponse,
  })
  async smartFolders() {
    this.logger.info('input={}');
    try {
      const folders = await this.querySmartFoldersUseCase.execute();
      const response = this.formatter.toSmartFoldersResponse(folders);
      this.logger.info(`completed`);
      return response;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
