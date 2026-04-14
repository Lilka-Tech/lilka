import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateMcpInput,
  MutationCreateMcpInput,
  MutationCreateMcpOutput,
  MutationDeleteMcpInput,
  MutationDeleteMcpOutput,
  MutationUpdateMcpInput,
  MutationUpdateMcpOutput,
  QueryMcpByIdInput,
  QueryMcpByIdOutput,
  QueryMcpsOutput,
  type UpdateMcpInput,
} from '@/server/lilka/mcp/domain/dtos/mcp.dto';
import { McpService } from '../../domain/services/mcp.service';
import { McpFormatter } from '../formatters/mcp.formatter';

@Router({ alias: 'mcpRouter' })
export class McpRouter {
  constructor(
    @Inject(McpService) private readonly mcpService: McpService,
    private readonly mcpFormatter: McpFormatter,
  ) {}

  @Query({
    output: QueryMcpsOutput,
  })
  async queryMcps() {
    const mcps = await this.mcpService.queryMcps();
    return this.mcpFormatter.toDtoList(mcps);
  }

  @Query({
    input: QueryMcpByIdInput,
    output: QueryMcpByIdOutput,
  })
  async queryMcpById(@Input() id: string) {
    const mcp = await this.mcpService.queryMcpById(id);
    return mcp ? this.mcpFormatter.toDto(mcp) : null;
  }

  @Mutation({
    input: MutationCreateMcpInput,
    output: MutationCreateMcpOutput,
  })
  async createMcp(@Input() input: CreateMcpInput) {
    const result = await this.mcpService.createMcp(input);
    return this.mcpFormatter.toCreateOutput(result);
  }

  @Mutation({
    input: MutationUpdateMcpInput,
    output: MutationUpdateMcpOutput,
  })
  async updateMcp(@Input() input: UpdateMcpInput) {
    const result = await this.mcpService.updateMcp(input);
    return this.mcpFormatter.toUpdateOutput(result);
  }

  @Mutation({
    input: MutationDeleteMcpInput,
    output: MutationDeleteMcpOutput,
  })
  deleteMcp(@Input() input: { id: string }) {
    return this.mcpService.deleteMcp(input.id);
  }
}
