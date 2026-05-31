import { Injectable } from '@nestjs/common';
import { MemoryStrategyKind } from '@/server/shared/enums/memories/memory-strategy-kind.enum';
import type { MemoryStrategyEntity } from '../entities/memory-strategy.entity';
import { MemoryStrategyRepository } from '../repositories/memory-strategy.repository';
import type { ExternalMcpStrategyConfig } from '../types/external-mcp-strategy-config.type';

@Injectable()
export class MemoryStrategyPolicyService {
  constructor(private readonly repository: MemoryStrategyRepository) {}

  async findEnabledKinds(): Promise<Set<MemoryStrategyKind>> {
    const strategies = await this.repository.findAll();
    return new Set(strategies.filter((strategy) => strategy.enabled).map((strategy) => strategy.kind));
  }

  isKindEnabled(kind: MemoryStrategyKind | undefined | null, enabledKinds: Set<MemoryStrategyKind>): boolean {
    if (!kind) return true;
    return enabledKinds.has(kind);
  }

  isScopeStrategyActive(
    strategy: { kind: MemoryStrategyKind; config?: Record<string, unknown> | null } | null | undefined,
    enabledKinds: Set<MemoryStrategyKind>,
  ): boolean {
    if (!strategy) return true;
    if (!this.isKindEnabled(strategy.kind, enabledKinds)) return false;
    if (strategy.kind === MemoryStrategyKind.EXTERNAL_MCP) {
      return this.hasExternalMcpConfig(strategy.config as ExternalMcpStrategyConfig | null | undefined);
    }
    return true;
  }

  hasExternalMcpConfig(config?: ExternalMcpStrategyConfig | null): boolean {
    return Boolean(config?.mcpId && config.searchToolName);
  }

  findExternalMcpStrategy(strategies: MemoryStrategyEntity[]): MemoryStrategyEntity | null {
    return (
      strategies.find((strategy) => strategy.kind === MemoryStrategyKind.EXTERNAL_MCP && strategy.enabled && this.hasExternalMcpConfig(strategy.config)) ??
      null
    );
  }
}
