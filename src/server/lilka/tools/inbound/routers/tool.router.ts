import { Inject } from '@nestjs/common';
import { Input, Query, Router } from 'nestjs-trpc';
import {
  QueryToolByIdInput,
  QueryToolByIdOutput,
  QueryToolsOutput,
} from '@/server/lilka/tools/domain/dtos/tool.dto';
import { ToolService } from '../../domain/services/tool.service';
import { ToolFormatter } from '../formatters/tool.formatter';

@Router({ alias: 'toolRouter' })
export class ToolRouter {
  constructor(
    @Inject(ToolService) private readonly toolService: ToolService,
    private readonly toolFormatter: ToolFormatter,
  ) {}

  @Query({
    output: QueryToolsOutput,
  })
  async queryTools() {
    const tools = await this.toolService.queryTools();
    return this.toolFormatter.toDtoList(tools);
  }

  @Query({
    input: QueryToolByIdInput,
    output: QueryToolByIdOutput,
  })
  async queryToolById(@Input() id: string) {
    const tool = await this.toolService.queryToolById(id);
    return tool ? this.toolFormatter.toDto(tool) : null;
  }
}
