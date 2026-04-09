import { Input, Query, Router } from 'nestjs-trpc';
import {
  QueryToolGroupBySlugInput,
  QueryToolGroupBySlugOutput,
  QueryToolGroupsOutput,
} from '@/server/modules/lilka/tools/inbound/dtos/tool-group.dtos';
import { ToolGroupService } from '../../domain/services/tool-group.service';

@Router()
export class ToolGroupRouter {
  constructor(private readonly toolGroupService: ToolGroupService) {}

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
