import { Input, Query, Router } from 'nestjs-trpc';
import { QueryToolGroupBySlugInput } from '@/server/lilka/tools/domain/dtos/tool-group.dto';
import { FindToolGroupBySlugUseCase } from '../../domain/use-cases/find-tool-group-by-slug.use-case';
import { QueryToolGroupsUseCase } from '../../domain/use-cases/query-tool-groups.use-case';
import { ToolFormatter } from '../formatters/tool.formatter';
import { ToolGroupResponseDto } from '../response-dtos/tool-group.response-dto';

@Router({ alias: 'toolGroupRouter' })
export class ToolGroupRouter {
  constructor(
    private readonly queryToolGroupsUseCase: QueryToolGroupsUseCase,
    private readonly findToolGroupBySlugUseCase: FindToolGroupBySlugUseCase,
    private readonly toolFormatter: ToolFormatter,
  ) {}

  @Query({
    output: ToolGroupResponseDto.QueryToolGroupsResponse,
  })
  async queryToolGroups() {
    const groups = await this.queryToolGroupsUseCase.execute();
    return this.toolFormatter.toToolGroupListResponse(groups);
  }

  @Query({
    input: QueryToolGroupBySlugInput,
    output: ToolGroupResponseDto.QueryToolGroupBySlugResponse,
  })
  async queryToolGroupBySlug(@Input() slug: string) {
    const group = await this.findToolGroupBySlugUseCase.execute(slug);
    return group ? this.toolFormatter.toToolGroupResponse(group) : null;
  }
}
