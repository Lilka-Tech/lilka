import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateMcpInput,
  MutationCreateMcp,
  MutationDeleteMcp,
  MutationUpdateMcp,
  QueryMcpById,
  QueryMcps,
  type UpdateMcpInput,
} from '@/server/modules/mcp/inbound/dtos/mcp.dtos';
import { McpService } from '../../domain/services/mcp.service';

@Router()
export class McpRouter {
  constructor(private readonly mcpService: McpService) {}

  @Query({
    output: QueryMcps.output,
  })
  queryMcps() {
    return this.mcpService.queryMcps();
  }

  @Query({
    input: QueryMcpById.input,
    output: QueryMcpById.output,
  })
  queryMcpById(@Input() id: string) {
    return this.mcpService.queryMcpById(id);
  }

  @Mutation({
    input: MutationCreateMcp.input,
    output: MutationCreateMcp.output,
  })
  createMcp(@Input() input: CreateMcpInput) {
    return this.mcpService.createMcp(input);
  }

  @Mutation({
    input: MutationUpdateMcp.input,
    output: MutationUpdateMcp.output,
  })
  updateMcp(@Input() input: UpdateMcpInput) {
    return this.mcpService.updateMcp(input);
  }

  @Mutation({
    input: MutationDeleteMcp.input,
    output: MutationDeleteMcp.output,
  })
  deleteMcp(@Input() input: { id: string }) {
    return this.mcpService.deleteMcp(input.id);
  }
}
