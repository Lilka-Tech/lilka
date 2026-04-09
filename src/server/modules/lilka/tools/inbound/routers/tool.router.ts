import { Input, Query, Router } from 'nestjs-trpc';
import {
  QueryToolByIdInput,
  QueryToolByIdOutput,
  QueryToolsOutput,
} from '@/server/modules/lilka/tools/inbound/dtos/tool.dtos';
import { ToolService } from '../../domain/services/tool.service';

@Router()
export class ToolRouter {
  constructor(private readonly toolService: ToolService) {}

  @Query({
    output: QueryToolsOutput,
  })
  queryTools() {
    return this.toolService.queryTools();
  }

  @Query({
    input: QueryToolByIdInput,
    output: QueryToolByIdOutput,
  })
  queryToolById(@Input() id: string) {
    return this.toolService.queryToolById(id);
  }
}
