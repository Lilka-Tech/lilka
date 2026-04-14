import { Input, Query, Router } from 'nestjs-trpc';
import {
  QueryToolByIdInput,
  QueryToolByIdOutput,
  QueryToolsOutput,
} from '@/server/lilka/tools/domain/dtos/tool.dto';
import { QueryToolByIdUseCase } from '../../domain/use-cases/query-tool-by-id.use-case';
import { QueryToolsUseCase } from '../../domain/use-cases/query-tools.use-case';
import { ToolFormatter } from '../formatters/tool.formatter';

@Router({ alias: 'toolRouter' })
export class ToolRouter {
  constructor(
    private readonly queryToolsUseCase: QueryToolsUseCase,
    private readonly queryToolByIdUseCase: QueryToolByIdUseCase,
    private readonly toolFormatter: ToolFormatter,
  ) {}

  @Query({
    output: QueryToolsOutput,
  })
  async queryTools() {
    const tools = await this.queryToolsUseCase.execute();
    return this.toolFormatter.toDtoList(tools);
  }

  @Query({
    input: QueryToolByIdInput,
    output: QueryToolByIdOutput,
  })
  async queryToolById(@Input() id: string) {
    const tool = await this.queryToolByIdUseCase.execute(id);
    return tool ? this.toolFormatter.toDto(tool) : null;
  }
}
