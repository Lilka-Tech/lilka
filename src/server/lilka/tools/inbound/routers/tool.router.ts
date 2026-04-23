import { PinoLogger } from 'nestjs-pino';
import { Input, Query, Router } from 'nestjs-trpc';
import { QueryToolByIdInput } from '@/server/lilka/tools/domain/dtos/tool.dto';
import { RouterHelper } from '@/server/shared/helpers/router.helper';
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
    return RouterHelper.executeWithLogs(this.logger, {}, async () => {
      const tools = await this.queryToolsUseCase.execute();
      return this.toolFormatter.toToolListResponse(tools);
    });
  }

  @Query({
    input: QueryToolByIdInput,
    output: ToolResponseDto.QueryToolByIdResponse,
  })
  async queryToolById(@Input() id: string) {
    return RouterHelper.executeWithLogs(this.logger, { id }, async () => {
      const tool = await this.queryToolByIdUseCase.execute(id);
      return tool ? this.toolFormatter.toToolResponse(tool) : null;
    });
  }
}
