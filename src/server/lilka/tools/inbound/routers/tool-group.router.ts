import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Query, Router } from 'nestjs-trpc';
import { QueryToolGroupBySlugInput, ToolGroupListResponseSchema, ToolGroupResponseSchema } from '@/server/lilka/tools/inbound/dtos/tool.dto';
import { toToolGroupListResponse, toToolGroupResponse } from '@/server/lilka/tools/inbound/formatters/tool-response.formatter';
import { FindToolGroupBySlugUseCase } from '../../domain/use-cases/find-tool-group-by-slug.use-case';
import { QueryToolGroupsUseCase } from '../../domain/use-cases/query-tool-groups.use-case';

@Router()
export class ToolGroupRouter {
  constructor(
    @InjectPinoLogger(ToolGroupRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryToolGroupsUseCase: QueryToolGroupsUseCase,
    private readonly findToolGroupBySlugUseCase: FindToolGroupBySlugUseCase,
  ) {}

  @Query({
    output: ToolGroupListResponseSchema,
  })
  async queryToolGroups() {
    this.logger.debug(`input={}`);
    try {
      const groups = await this.queryToolGroupsUseCase.execute();
      const result = toToolGroupListResponse(groups);
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryToolGroupBySlugInput,
    output: ToolGroupResponseSchema.nullable(),
  })
  async queryToolGroupBySlug(@Input() slug: string) {
    this.logger.debug(`input=${JSON.stringify({ slug })}`);
    try {
      const group = await this.findToolGroupBySlugUseCase.execute(slug);
      const result = group ? toToolGroupResponse(group) : null;
      this.logger.debug(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
