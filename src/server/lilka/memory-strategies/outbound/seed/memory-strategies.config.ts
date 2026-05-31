import { MemoryStrategyKind } from '@/server/shared/enums/memories/memory-strategy-kind.enum';

export const MEMORY_STRATEGY_CONFIGS = [
  {
    kind: MemoryStrategyKind.PROFILE_SUMMARY,
    name: 'Profile summary',
    description: 'Stores compact user preferences and durable personal facts.',
    enabled: true,
    config: {},
  },
  {
    kind: MemoryStrategyKind.PROJECT_KNOWLEDGE,
    name: 'Project knowledge',
    description: 'Stores project decisions, conventions, file paths, and working context.',
    enabled: true,
    config: {},
  },
  {
    kind: MemoryStrategyKind.AGENT_OPERATIONAL,
    name: 'Agent operational',
    description: 'Stores agent-specific execution patterns, failures, commands, and corrections.',
    enabled: true,
    config: {},
  },
  {
    kind: MemoryStrategyKind.SKILL_NOTES,
    name: 'Skill notes',
    description: 'Stores skill-specific usage lessons and improvement guidance.',
    enabled: true,
    config: {},
  },
  {
    kind: MemoryStrategyKind.EXTERNAL_MCP,
    name: 'MemPalace (MCP externo)',
    description: 'Busca memórias no MemPalace via MCP. Ao ativar, o servidor MCP é instalado e conectado automaticamente.',
    enabled: false,
    config: {
      provider: 'mempalace',
      mcpId: null,
      mcpName: 'MemPalace',
      searchToolName: null,
      readToolName: null,
      searchSourceToolName: 'mempalace_search',
      readSourceToolName: 'mempalace_status',
      searchLimit: 5,
    },
  },
] as const;
