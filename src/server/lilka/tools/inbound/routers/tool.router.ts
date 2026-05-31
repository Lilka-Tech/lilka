import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Query, Router } from 'nestjs-trpc';
import { QueryToolByIdInput, ToolListResponseSchema, ToolResponseSchema } from '@/server/lilka/tools/inbound/dtos/tool.dto';
import { toToolListResponse, toToolResponse } from '@/server/lilka/tools/inbound/formatters/tool-response.formatter';
import { QueryToolByIdUseCase } from '../../domain/use-cases/query-tool-by-id.use-case';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';

@Router()
export class ToolRouter {
  constructor(
    @InjectPinoLogger(ToolRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryToolsUseCase: QueryToolsUseCase,
    private readonly queryToolByIdUseCase: QueryToolByIdUseCase,
  ) {}

  @Query({
    output: ToolListResponseSchema,
  })
  async queryTools() {
    this.logger.info('input={}');

    const tools = await this.queryToolsUseCase.execute();

    this.logger.info(`completed count=${tools.length}`);
    return toToolListResponse(tools);
  }

  @Query({
    input: QueryToolByIdInput,
    output: ToolResponseSchema.nullable(),
  })
  async queryToolById(@Input() id: string) {
    this.logger.info(`input=${JSON.stringify({ id })}`);

    const tool = await this.queryToolByIdUseCase.execute(id);

    this.logger.info(`completed found=${Boolean(tool)}`);
    return tool ? toToolResponse(tool) : null;
  }
}
