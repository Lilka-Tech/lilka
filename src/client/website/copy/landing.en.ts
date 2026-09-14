export const landingCopy = {
  nav: {
    transparency: 'Transparency',
    sharing: 'Sharing',
    context: 'Context',
    agencies: 'Agencies',
  },
  hero: {
    title: 'See what your agents actually do.',
    subtitle:
      'Lilka is a desktop workspace for designing, running, and improving AI agents — with nothing hidden and nothing left to chance.',
    ctaSecondary: 'Follow the story ↓',
  },
  transparency: {
    id: 'transparency',
    title: "It's not magic. You just can't see it.",
    paragraphs: [
      'System prompts. Tools. Skills. Memory. Plugins.',
      'The industry sells them like secrets — like the agent just knows. Lilka shows you everything: what is loaded, what gets called, and what each agent is allowed to use.',
    ],
    plugins: {
      lead: 'Plugins are great.',
      emphasis: 'Definition and clarity are what actually matter.',
      body: 'Install what you want — then define which agents use what, in which step. No capability sprawl pretending to be intelligence.',
    },
    tourLabel: 'Model context · prompts, tools, MCPs and skills',
  },
  sharing: {
    id: 'sharing',
    title: "Your best agent setup shouldn't die on one laptop.",
    paragraphs: [
      'Skills in a folder. Prompts in someone\'s head. A harness that only works on one machine.',
      'Lilka versions and shares your project harness through git — agents, agencies, tools, MCP configuration, and commands. Your team builds on what already works instead of rebuilding it from scratch.',
      'Project memory and personal memory stay separate. Private memory stores and credentials are excluded from shared project snapshots.',
    ],
    diagramAlt:
      'Skills, agents, agencies, tools, MCPs, commands, conversations and tasks connected to a git branch.',
  },
  context: {
    id: 'context',
    title: "You don't need another spec doc. You need the conversation.",
    paragraphs: [
      'Playbooks. Architecture diagrams. Markdown written by an LLM and filed away.',
      'Lilka keeps memory done right and full chat history — so the context you need is already in the work. The chat is the record. More useful than a summary pretending to be the truth.',
    ],
    tourLabel: 'Agency flow · explicit context handoff between steps',
  },
  agencies: {
    id: 'agencies',
    title: 'Skills guess. Loops hope. Agencies define.',
    punchline: "Your agent doesn't need a group chat.",
    punchlineEmphasis: 'It needs a process.',
    paragraphs: [
      'A skill tries to encode a process. A loop tries to repeat one.',
      'An agency is the process — steps, owners, review, re-run. Out of the abstract and into something you can see, edit, and refine. That is what beats throwing more agents into a room and hoping they figure it out.',
    ],
    tourLabel: 'Dev Task Agency · Collector → Planner → Executor → Reviewer',
    docsLink: 'See how agencies work →',
  },
  permissions: {
    id: 'permissions',
    title: "Your commit agent shouldn't be able to delete your database.",
    body: 'Give each agent exactly the tools it needs — nothing more. Fine-grained, per-agent permissions, set once and enforced every time.',
    tourLabel: 'Commit Agent · denied file deletion, allowed git commit',
  },
  cloud: {
    id: 'cloud',
    title: 'Run it local. Scale when it matters.',
    paragraphs: [
      'Trigger trusted agencies from webhooks, alerts, and schedules — when Lilka Cloud is ready.',
      'Local, with your own keys or via ACP. Same model as the agents you already run on your machine.',
    ],
    badge: 'Coming soon — not available yet',
    notifyLink: 'Get notified when Cloud launches →',
    diagramAlt: 'Local laptop with BYOK and ACP connected to Lilka Cloud: alert to agency to resolved.',
  },
  download: {
    id: 'download',
    title: 'Stop hoping your agent gets it right.',
    titleEmphasis: 'Start telling it exactly what to do.',
    button: 'Download Lilka',
  },
  footer: {
    copyright: '© 2026 Lilka',
    documentation: 'Documentation',
    privacy: 'Privacy',
    retention: 'Data retention',
    terms: 'Terms of use',
    contribute: 'Contribute',
    contributors: 'Contributors',
  },
  tourCaption: 'Product tour',
} as const;

export const landingSectionOrder = [
  'top',
  landingCopy.transparency.id,
  landingCopy.sharing.id,
  landingCopy.context.id,
  landingCopy.agencies.id,
  landingCopy.permissions.id,
  landingCopy.cloud.id,
  landingCopy.download.id,
] as const;
