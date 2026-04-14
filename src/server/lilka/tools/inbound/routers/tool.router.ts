import { Inject } from '@nestjs/common';
import { Input, Query, Router } from 'nestjs-trpc';
import {
  QueryToolByIdInput,
  QueryToolByIdOutput,
  QueryToolsOutput,
} from '@/server/lilka/tools/domain/dtos/tool.dto';
import { ToolService } from '../../domain/services/tool.service';

@Router({ alias: 'toolRouter' })
export class ToolRouter {
  constructor(@Inject(ToolService) private readonly toolService: ToolService) {}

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
