export const RUNTIME_CONTEXT_BEHAVIOR_DEFAULT_PROMPTS = {
  'agent-controller': {
    controllerMode: 'generative',
    executorKind: 'model',
    modelId: '',
    decisionModelId: '',
    closedEscalationMode: 'none',
  },
  'memory-context': {
    executorKind: 'model',
    modelId: '',
    retrieval: 'true',
    scopes: 'user,project',
    maxResults: '6',
    selectionFallback: 'retrieval_order',
    writeMode: 'tools',
  },
  'knowledge-context': {
    executorKind: 'model',
    modelId: '',
    retrieval: 'true',
    selectionFallback: 'retrieval_order',
  },
  'context-filter': {
    executorKind: 'model',
    modelId: '',
  },
  'tool-routing': {
    executorKind: 'model',
    modelId: '',
  },
  'reasoning-auxiliary': { executorKind: 'model', modelId: '' },
  'generation-auxiliary': { executorKind: 'model', modelId: '' },
  'coding-auxiliary': { executorKind: 'model', modelId: '' },
  'memory-write-tool': { executorKind: 'model', modelId: '' },
  'subagent-delegation': { executorKind: 'model', modelId: '', maxCalls: '3', maxConcurrent: '3', maxDepth: '3' },
  'workflow-transition': { executorKind: 'model', modelId: '', decisionModelId: '' },
} as const satisfies Record<string, Record<string, string>>;
