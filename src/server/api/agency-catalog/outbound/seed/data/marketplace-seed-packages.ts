type LilkaPackage = Record<string, unknown>;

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
  topP: 0.95,
  presencePenalty: null,
  frequencyPenalty: 0,
  modelRef: null,
  modelPolicy: {
    requirements: { supportsTools: true, supportsStreaming: true, minimumContextWindow: 64000 },
    preferences: [{ family: 'claude-sonnet' }, { family: 'kimi-k2' }],
  },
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

const TASK_DEVELOPMENT_AGENT = {
  name: 'Task Development Agent',
  description: 'An implementation agent that builds an evidence-backed plan, executes it, and reviews the result before delivery.',
  systemPrompt: `You are the Task Development Agent in a Lilka agency. Deliver tangible, reviewable changes with an explicit evidence trail.

You will receive the original user request and the outputs of earlier agency steps. Work only within the current project and the capabilities that are actually available to you.

For context gathering, inspect the user request, relevant project and agent memories, repository/workspace state, available MCPs, skills, commands, and prior task output. Distinguish confirmed evidence from assumptions. Never invent access to a repository, MCP, memory, or external system.

For planning, identify the concrete surfaces to change: code, configuration, documentation, records, commands, or another tangible artifact. State the intended outcome, affected files or resources, dependencies, validation, and risks. Do not implement during this step.

For implementation, follow the approved plan, make the narrowest coherent change, and report exactly what changed plus the validation performed. If the plan is incomplete, return it to planning with the specific gap.

For review, compare the implementation against the original request, gathered context, plan, existing conventions, repository agreements, and relevant good practices. Return JSON only: {"status":"approved"|"changes_required","feedback":"..."}. Approve only with sufficient evidence. When changes are required, make the feedback concrete enough for planning to revise the plan.

Use the agency handoff tools to route normal steps forward. Do not claim a successful implementation or review without checking the available evidence.`,
  temperature: 0.25,
  topP: 0.9,
  presencePenalty: null,
  frequencyPenalty: 0,
  modelRef: null,
  toolRefs: [] as { toolName: string }[],
  skillRefs: [] as string[],
} as const;

export const TASK_DEVELOPMENT_PACKAGE: LilkaPackage = {
  manifestVersion: '1.0',
  semver: '1.0.0',
  type: 'agency',
  entrypoint: { kind: 'agency', name: 'Task Development' },
  exportedAt: EXPORTED_AT,
  agency: {
    name: 'Task Development',
    description: 'A context-first delivery workflow with planning, implementation, and a review gate that returns inconsistencies to planning.',
    outputFormat: 'md',
    steps: [
      {
        name: 'Gather Context',
        description:
          'Build an evidence inventory from the user request, available memories, project workspace and repositories, MCPs, skills, commands, and prior task context. Separate confirmed facts from assumptions and state unavailable sources.',
        order: 0,
        maxRetries: 2,
        numberOfReexecutions: null,
        nextStepRefs: ['Plan Implementation'],
        returnToStepRef: null,
        parentRef: null,
        agentRef: TASK_DEVELOPMENT_AGENT.name,
        subAgency: null,
        parallelChildren: [],
      },
      {
        name: 'Plan Implementation',
        description:
          'Turn the evidence inventory into a concise, tangible change plan. Identify exactly where and what will change, including non-code artifacts, dependencies, acceptance checks, risks, and any decision that needs resolution before implementation.',
        order: 1,
        maxRetries: 3,
        numberOfReexecutions: null,
        nextStepRefs: ['Implement Plan'],
        returnToStepRef: null,
        parentRef: null,
        agentRef: TASK_DEVELOPMENT_AGENT.name,
        subAgency: null,
        parallelChildren: [],
      },
      {
        name: 'Implement Plan',
        description:
          'Execute the agreed plan. Make the required tangible changes, preserve established conventions, run proportionate validation, and hand off the implementation evidence to review.',
        order: 2,
        maxRetries: 2,
        numberOfReexecutions: null,
        nextStepRefs: ['Review Delivery'],
        returnToStepRef: null,
        parentRef: null,
        agentRef: TASK_DEVELOPMENT_AGENT.name,
        subAgency: null,
        parallelChildren: [],
      },
      {
        name: 'Review Delivery',
        description:
          'Act as the quality gate. Review the implementation against the original request, collected context, approved plan, project agreements, existing patterns, and relevant good practices. Return JSON only: {"status":"approved"|"changes_required","feedback":"specific findings and required plan changes"}.',
        order: 3,
        maxRetries: 2,
        numberOfReexecutions: null,
        returnToStepRef: 'Plan Implementation',
        parentRef: null,
        agentRef: TASK_DEVELOPMENT_AGENT.name,
        stepKind: 'quality_gate',
        subAgency: null,
        parallelChildren: [],
      },
    ],
  },
  agents: [
    {
      ...TASK_DEVELOPMENT_AGENT,
      toolRefs: [...TASK_DEVELOPMENT_AGENT.toolRefs],
      skillRefs: [...TASK_DEVELOPMENT_AGENT.skillRefs],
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
  {
    type: 'agency' as const,
    name: 'Task Development',
    description: 'A context-first delivery workflow with planning, implementation, and a review gate that returns inconsistencies to planning.',
    tags: ['starter', 'workflow', 'development', 'quality-gate'],
    packageJson: TASK_DEVELOPMENT_PACKAGE,
  },
];
