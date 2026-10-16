export const LILKAGENT_NAME = 'lilkagent';

/** Legacy global default agents reconciled into the per-project lilkagent when missing. */
export const LILKAGENT_LEGACY_AGENT_NAMES = ['Assistente Geral', 'Lilka', 'General Assistant'] as const;

export const LILKAGENT_DESCRIPTION =
  'Primary project assistant: executes work with tools, manages the Lilka workspace when needed, and learns from feedback. Hooks handle memory extraction, titles, compression, and post-session improvement review.';
