import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateMcpInput,
  MutationCreateMcpInput,
  MutationDeleteMcpInput,
  MutationUpdateMcpInput,
  QueryMcpByIdInput,
  type UpdateMcpInput,
} from '@/server/lilka/mcp/domain/dtos/mcp.dto';
import { McpResponseDto } from '@/server/lilka/mcp/inbound/response-dtos/mcp.response-dto';
import { CreateMcpUseCase } from '../../domain/use-cases/create-mcp.use-case';
import { DeleteMcpUseCase } from '../../domain/use-cases/delete-mcp.use-case';
import { QueryMcpByIdUseCase } from '../../domain/use-cases/query-mcp-by-id.use-case';
import { QueryMcpsUseCase } from '../../domain/use-cases/query-mcps.use-case';
import { UpdateMcpUseCase } from '../../domain/use-cases/update-mcp.use-case';
import { McpFormatter } from '../formatters/mcp.formatter';

@Router({ alias: 'mcpRouter' })
export class McpRouter {
  constructor(
    private readonly queryMcpsUseCase: QueryMcpsUseCase,
    private readonly queryMcpByIdUseCase: QueryMcpByIdUseCase,
    private readonly createMcpUseCase: CreateMcpUseCase,
    private readonly updateMcpUseCase: UpdateMcpUseCase,
    private readonly deleteMcpUseCase: DeleteMcpUseCase,
    private readonly mcpFormatter: McpFormatter,
  ) {}

  @Query({
    output: McpResponseDto.QueryMcpsOutput,
  })
  async queryMcps() {
    const mcps = await this.queryMcpsUseCase.execute();
    return this.mcpFormatter.toMcpListResponse(mcps);
  }

  @Query({
    input: QueryMcpByIdInput,
    output: McpResponseDto.QueryMcpByIdOutput,
  })
  async queryMcpById(@Input() id: string) {
    const mcp = await this.queryMcpByIdUseCase.execute(id);
    return mcp ? this.mcpFormatter.toMcpResponse(mcp) : null;
  }

  @Mutation({
    input: MutationCreateMcpInput,
    output: McpResponseDto.MutationCreateMcpOutput,
  })
  async createMcp(@Input() input: CreateMcpInput) {
    const result = await this.createMcpUseCase.execute(input);
    return this.mcpFormatter.toMcpCreateConnectResponse(result);
  }

  @Mutation({
    input: MutationUpdateMcpInput,
    output: McpResponseDto.MutationUpdateMcpOutput,
  })
  async updateMcp(@Input() input: UpdateMcpInput) {
    const result = await this.updateMcpUseCase.execute(input);
    return this.mcpFormatter.toMcpUpdateConnectResponse(result);
  }

  @Mutation({
    input: MutationDeleteMcpInput,
    output: McpResponseDto.MutationDeleteMcpOutput,
  })
  deleteMcp(@Input() input: { id: string }) {
    return this.deleteMcpUseCase.execute(input.id);
  }
}
