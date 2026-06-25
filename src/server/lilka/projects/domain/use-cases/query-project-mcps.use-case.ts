import { Injectable } from '@nestjs/common';
import { McpRepository } from '@/server/lilka/mcps/domain/repositories/mcp.repository';

export interface ProjectMcpOutput {
  id: string;
  name: string;
  transport: string;
  needsEnvSetup: boolean;
}

@Injectable()
export class QueryProjectMcpsUseCase {
  constructor(
    private readonly mcpRepository: McpRepository,
  ) {}

  async execute(projectId: string): Promise<ProjectMcpOutput[]> {
    const mcps = await this.mcpRepository.findAll();
    return mcps.map((mcp) => ({
      id: mcp.id,
      name: mcp.name,
      transport: mcp.transport,
      needsEnvSetup: Boolean(mcp.envData && Object.values(mcp.envData).some((v) => !v)),
    }));
  }
}
