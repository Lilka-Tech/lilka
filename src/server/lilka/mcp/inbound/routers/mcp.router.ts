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

@Router({ alias: 'mcpRouter' })
export class McpRouter {
  constructor(@Inject(McpService) private readonly mcpService: McpService) {}

  @Query({
    output: QueryMcpsOutput,
  })
  queryMcps() {
    return this.mcpService.queryMcps();
  }

  @Query({
    input: QueryMcpByIdInput,
    output: QueryMcpByIdOutput,
  })
  queryMcpById(@Input() id: string) {
    return this.mcpService.queryMcpById(id);
  }

  @Mutation({
    input: MutationCreateMcpInput,
    output: MutationCreateMcpOutput,
  })
  createMcp(@Input() input: CreateMcpInput) {
    return this.mcpService.createMcp(input);
  }

  @Mutation({
    input: MutationUpdateMcpInput,
    output: MutationUpdateMcpOutput,
  })
  updateMcp(@Input() input: UpdateMcpInput) {
    return this.mcpService.updateMcp(input);
  }

  @Mutation({
    input: MutationDeleteMcpInput,
    output: MutationDeleteMcpOutput,
  })
  deleteMcp(@Input() input: { id: string }) {
    return this.mcpService.deleteMcp(input.id);
  }
}
