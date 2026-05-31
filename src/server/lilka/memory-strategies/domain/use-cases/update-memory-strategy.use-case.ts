import { Injectable, NotFoundException } from '@nestjs/common';
import { MemoryStrategyKind } from '@/server/shared/enums/memories/memory-strategy-kind.enum';
import { MemoryStrategyRepository } from '../repositories/memory-strategy.repository';
import { ExternalMcpMemoryProvisioningService } from '../services/external-mcp-memory-provisioning.service';
import type { ExternalMcpStrategyConfig } from '../types/external-mcp-strategy-config.type';

export type UpdateMemoryStrategyInput = {
  id: string;
  name?: string;
  description?: string;
  enabled?: boolean;
  config?: Record<string, unknown> | null;
};

@Injectable()
export class UpdateMemoryStrategyUseCase {
  constructor(
    private readonly repository: MemoryStrategyRepository,
    private readonly externalMcpProvisioning: ExternalMcpMemoryProvisioningService,
  ) {}

  async execute({ id, ...data }: UpdateMemoryStrategyInput) {
    const existing = await this.repository.findById(id);
    if (!existing) throw new NotFoundException(`Memory strategy not found: ${id}`);

    const nextEnabled = data.enabled ?? existing.enabled;
    let nextConfig = data.config === undefined ? existing.config : data.config;

    if (existing.kind === MemoryStrategyKind.EXTERNAL_MCP) {
      if (nextEnabled) {
        nextConfig = await this.externalMcpProvisioning.provision((nextConfig ?? existing.config) as ExternalMcpStrategyConfig);
      } else if (data.enabled === false) {
        await this.externalMcpProvisioning.disconnectConfiguredMcp((existing.config ?? null) as ExternalMcpStrategyConfig);
      }
    }

    const result = await this.repository.update(id, {
      ...data,
      ...(data.config !== undefined || existing.kind === MemoryStrategyKind.EXTERNAL_MCP ? { config: nextConfig } : {}),
    });
    if (!result) throw new NotFoundException(`Memory strategy not found: ${id}`);
    return result;
  }
}
