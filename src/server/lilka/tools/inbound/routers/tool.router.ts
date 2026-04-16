import { PinoLogger } from 'nestjs-pino';
import { Input, Query, Router } from 'nestjs-trpc';
import { QueryToolByIdInput } from '@/server/lilka/tools/domain/dtos/tool.dto';
import { QueryToolByIdUseCase } from '../../domain/use-cases/query-tool-by-id.use-case';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';
import { ToolFormatter } from '../formatters/tool.formatter';
import { ToolResponseDto } from '../response-dtos/tool.response-dto';

@Router({ alias: 'toolRouter' })
export class ToolRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryToolsUseCase: QueryToolsUseCase,
    private readonly queryToolByIdUseCase: QueryToolByIdUseCase,
    private readonly toolFormatter: ToolFormatter,
  ) {}

  @Query({
    output: ToolResponseDto.QueryToolsResponse,
  })
  async queryTools() {
    this.logger.info(`input={}`);
    try {
      const tools = await this.queryToolsUseCase.execute();
      const result = this.toolFormatter.toToolListResponse(tools);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryToolByIdInput,
    output: ToolResponseDto.QueryToolByIdResponse,
  })
  async queryToolById(@Input() id: string) {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      const tool = await this.queryToolByIdUseCase.execute(id);
      const result = tool ? this.toolFormatter.toToolResponse(tool) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
