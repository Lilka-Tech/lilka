import { Inject } from '@nestjs/common';
import { Input, Query, Router } from 'nestjs-trpc';
import {
  QueryToolGroupBySlugInput,
  QueryToolGroupBySlugOutput,
  QueryToolGroupsOutput,
} from '@/server/lilka/tools/domain/dtos/tool-group.dto';
import { ToolGroupService } from '../../domain/services/tool-group.service';

@Router({ alias: 'toolGroupRouter' })
export class ToolGroupRouter {
  constructor(@Inject(ToolGroupService) private readonly toolGroupService: ToolGroupService) {}

  @Query({
    output: QueryToolGroupsOutput,
  })
  queryToolGroups() {
    return this.toolGroupService.queryToolGroups();
  }

  @Query({
    input: QueryToolGroupBySlugInput,
    output: QueryToolGroupBySlugOutput,
  })
  queryToolGroupBySlug(@Input() slug: string) {
    return this.toolGroupService.findBySlug(slug);
  }
}
