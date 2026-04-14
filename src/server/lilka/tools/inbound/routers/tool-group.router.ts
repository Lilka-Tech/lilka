import { Inject } from '@nestjs/common';
import { Input, Query, Router } from 'nestjs-trpc';
import {
  QueryToolGroupBySlugInput,
  QueryToolGroupBySlugOutput,
  QueryToolGroupsOutput,
} from '@/server/lilka/tools/domain/dtos/tool-group.dto';
import { ToolGroupService } from '../../domain/services/tool-group.service';
import { ToolFormatter } from '../formatters/tool.formatter';

@Router({ alias: 'toolGroupRouter' })
export class ToolGroupRouter {
  constructor(
    @Inject(ToolGroupService) private readonly toolGroupService: ToolGroupService,
    private readonly toolFormatter: ToolFormatter,
  ) {}

  @Query({
    output: QueryToolGroupsOutput,
  })
  async queryToolGroups() {
    const groups = await this.toolGroupService.queryToolGroups();
    return this.toolFormatter.toGroupDtoList(groups);
  }

  @Query({
    input: QueryToolGroupBySlugInput,
    output: QueryToolGroupBySlugOutput,
  })
  async queryToolGroupBySlug(@Input() slug: string) {
    const group = await this.toolGroupService.findBySlug(slug);
    return group ? this.toolFormatter.toGroupDto(group) : null;
  }
}
