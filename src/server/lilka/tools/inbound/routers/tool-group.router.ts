import { PinoLogger } from 'nestjs-pino';
import { Input, Query, Router } from 'nestjs-trpc';
import { QueryToolGroupBySlugInput } from '@/server/lilka/tools/domain/dtos/tool-group.dto';
import { FindToolGroupBySlugUseCase } from '../../domain/use-cases/find-tool-group-by-slug.use-case';
import { QueryToolGroupsUseCase } from '../../domain/use-cases/query-tool-groups.use-case';
import { ToolFormatter } from '../formatters/tool.formatter';
import { ToolGroupResponseDto } from '../response-dtos/tool-group.response-dto';

@Router({ alias: 'toolGroupRouter' })
export class ToolGroupRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryToolGroupsUseCase: QueryToolGroupsUseCase,
    private readonly findToolGroupBySlugUseCase: FindToolGroupBySlugUseCase,
    private readonly toolFormatter: ToolFormatter,
  ) {}

  @Query({
    output: ToolGroupResponseDto.QueryToolGroupsResponse,
  })
  async queryToolGroups() {
    this.logger.info(`input={}`);
    try {
      const groups = await this.queryToolGroupsUseCase.execute();
      const result = this.toolFormatter.toToolGroupListResponse(groups);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Query({
    input: QueryToolGroupBySlugInput,
    output: ToolGroupResponseDto.QueryToolGroupBySlugResponse,
  })
  async queryToolGroupBySlug(@Input() slug: string) {
    this.logger.info(`input=${JSON.stringify({ slug })}`);
    try {
      const group = await this.findToolGroupBySlugUseCase.execute(slug);
      const result = group ? this.toolFormatter.toToolGroupResponse(group) : null;
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
