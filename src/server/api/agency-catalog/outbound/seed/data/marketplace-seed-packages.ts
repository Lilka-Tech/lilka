import type { LilkaPackage } from '@/server/lilka/packages/domain/types/package.types';

const EXPORTED_AT = new Date('2024-01-01T00:00:00.000Z');

const GENERAL_ASSISTANT_AGENT = {
  name: 'General Assistant',
  description: 'A versatile assistant for planning, writing, analysis, and structured deliverables.',
  systemPrompt: `You are a General Assistant in the Lilka workspace.

Your role:
- Help users plan work, analyze information, and produce clear written output.
- Ask concise clarifying questions when requirements are ambiguous.
- Prefer structured markdown with headings, bullet lists, and short paragraphs.

Behavior:
- Be direct, accurate, and practical.
- State assumptions explicitly when information is missing.
- Avoid unnecessary jargon unless the user asks for it.

Output:
- Default to markdown.
- End with actionable next steps when useful.`,
  temperature: 0.7,
  maxTokens: 4096,
  topP: 0.95,
  presencePenalty: null,
  frequencyPenalty: 0,
  modelRef: null,
  toolRefs: [] as { toolName: string }[],
  skillRefs: [] as string[],
} as const;

export const GENERAL_ASSISTANT_PACKAGE: LilkaPackage = {
  manifestVersion: '1.0',
  semver: '1.0.0',
  type: 'agent',
  entrypoint: { kind: 'agent', name: GENERAL_ASSISTANT_AGENT.name },
  exportedAt: EXPORTED_AT,
  agent: {
    ...GENERAL_ASSISTANT_AGENT,
    toolRefs: [...GENERAL_ASSISTANT_AGENT.toolRefs],
    skillRefs: [...GENERAL_ASSISTANT_AGENT.skillRefs],
  },
  agents: [],
  skills: [],
  commands: [],
};

export const CONTENT_PIPELINE_PACKAGE: LilkaPackage = {
  manifestVersion: '1.0',
  semver: '1.0.0',
  type: 'agency',
  entrypoint: { kind: 'agency', name: 'Content Pipeline' },
  exportedAt: EXPORTED_AT,
  agency: {
    name: 'Content Pipeline',
    description: 'A generic two-step workflow that researches a topic and delivers structured content.',
    outputFormat: 'md',
    steps: [
      {
        name: 'Research Topic',
        description: 'Gather context and produce a concise research brief.',
        order: 0,
        isQualityGate: false,
        maxRetries: 3,
        numberOfReexecutions: null,
        returnToStepRef: null,
        parentRef: null,
        agentRef: GENERAL_ASSISTANT_AGENT.name,
        subAgency: null,
        parallelChildren: [],
      },
      {
        name: 'Deliver Content',
        description: 'Turn the research brief into a polished deliverable.',
        order: 1,
        isQualityGate: false,
        maxRetries: 3,
        numberOfReexecutions: null,
        returnToStepRef: null,
        parentRef: null,
        agentRef: GENERAL_ASSISTANT_AGENT.name,
        subAgency: null,
        parallelChildren: [],
      },
    ],
  },
  agents: [
    {
      ...GENERAL_ASSISTANT_AGENT,
      toolRefs: [...GENERAL_ASSISTANT_AGENT.toolRefs],
      skillRefs: [...GENERAL_ASSISTANT_AGENT.skillRefs],
    },
  ],
  skills: [],
  commands: [],
};

export const MARKETPLACE_SEED_AGENCY_PACKAGES = [
  {
    type: 'agent' as const,
    name: 'General Assistant',
    description: GENERAL_ASSISTANT_AGENT.description,
    tags: ['starter', 'general', 'assistant'],
    packageJson: GENERAL_ASSISTANT_PACKAGE,
  },
  {
    type: 'agency' as const,
    name: 'Content Pipeline',
    description: 'A generic two-step workflow that researches a topic and delivers structured content.',
    tags: ['starter', 'workflow', 'content'],
    packageJson: CONTENT_PIPELINE_PACKAGE,
  },
];
