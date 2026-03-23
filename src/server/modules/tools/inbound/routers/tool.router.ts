import { Input, Query, Router } from 'nestjs-trpc';
import { QueryToolById, QueryTools } from '@/server/modules/tools/inbound/dtos/tool.dtos';
import { ToolService } from '../../domain/services/tool.service';

@Router()
export class ToolRouter {
  constructor(private readonly toolService: ToolService) {}

  @Query({
    output: QueryTools.output,
  })
  queryTools() {
    return this.toolService.queryTools();
  }

  @Query({
    input: QueryToolById.input,
    output: QueryToolById.output,
  })
  queryToolById(@Input() id: string) {
    return this.toolService.queryToolById(id);
  }
}
