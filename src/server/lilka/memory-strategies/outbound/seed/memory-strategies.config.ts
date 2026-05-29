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
    name: 'External MCP',
    description: 'Retrieves memories from an external MCP such as mempalace when configured.',
    enabled: false,
    config: {
      mcpId: null,
      searchToolName: null,
      readToolName: null,
    },
  },
] as const;
