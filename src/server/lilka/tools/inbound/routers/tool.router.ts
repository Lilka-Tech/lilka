import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Query, Router } from 'nestjs-trpc';
import { CapabilityCatalogService } from '@/server/lilka/tools/application/services/capability-catalog.service';
import { CapabilityCatalogResponseSchema, QueryCapabilityCatalogInput } from '@/server/lilka/tools/inbound/dtos/capability-catalog.dto';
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
    private readonly capabilityCatalog: CapabilityCatalogService,
  ) {}

  @Query({
    output: ToolListResponseSchema,
  })
  async queryTools() {
    this.logger.info('input={}');

    const tools = await this.queryToolsUseCase.execute();

    this.logger.debug(`completed count=${tools.length}`);
    return toToolListResponse(tools);
  }

  @Query({
    input: QueryToolByIdInput,
    output: ToolResponseSchema.nullable(),
  })
  async queryToolById(@Input() id: string) {
    this.logger.debug(`input=${JSON.stringify({ id })}`);

    const tool = await this.queryToolByIdUseCase.execute(id);

    this.logger.debug(`completed found=${Boolean(tool)}`);
    return tool ? toToolResponse(tool) : null;
  }

  @Query({ input: QueryCapabilityCatalogInput, output: CapabilityCatalogResponseSchema })
  async queryCapabilityCatalog(
    @Input() input: {
      agentId: string;
      projectId?: string;
      currentDepth?: number;
      maxDepth?: number;
      subagentRole?: 'team-leader' | 'worker';
      agencyExecutionPreview?: 'handoff' | 'task_terminal' | 'subagency_terminal' | 'parallel_branch';
    },
  ) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    const capabilities = await this.capabilityCatalog.query(input);
    this.logger.debug(`completed count=${capabilities.length}`);
    return capabilities;
  }
}
