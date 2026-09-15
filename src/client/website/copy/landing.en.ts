export const landingCopy = {
  nav: {
    transparency: 'Transparency',
    sharing: 'Sharing',
    context: 'Context',
    agencies: 'Agencies',
  },
  hero: {
    title: 'See what your agents actually do.',
    subtitle: 'Lilka is a desktop workspace for designing, running, and improving AI agents — with nothing hidden and nothing left to chance.',
    ctaSecondary: 'Follow the story',
    ledger: {
      heading: 'One run, as recorded',
      columns: { time: 'at', tool: 'tool', duration: 'took' },
      summary: (calls: number, seconds: number) => `${calls} tool calls in ${seconds} s, then the answer.`,
      more: (count: number, allOk: boolean) => `${count} more ${count === 1 ? 'call' : 'calls'}${allOk ? ', all completed' : ''}`,
      verdictLabel: 'Verdict',
    },
  },
  transparency: {
    id: 'transparency',
    label: 'Transparency',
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
    tour: {
      caption: 'The Reviewer’s skills and MCP servers, then every tool the Collector called in its last run.',
      alt: 'Lilka showing an agent’s capabilities list, then a conversation with the full trail of tool calls expanded.',
    },
  },
  sharing: {
    id: 'sharing',
    label: 'Sharing',
    title: "Your best agent setup shouldn't die on one laptop.",
    paragraphs: [
      "Skills in a folder. Prompts in someone's head. A harness that only works on one machine.",
      'Lilka versions and shares your project harness through git — agents, agencies, tools, MCP configuration, and commands. Your team builds on what already works instead of rebuilding it from scratch.',
      'Project memory and personal memory stay separate. Private memory stores and credentials are excluded from shared project snapshots.',
    ],
    diagram: {
      folder: '.lilka/',
      entries: ['agents', 'agencies', 'skills', 'tools', 'mcps', 'commands'],
      excluded: ['memory/private', 'credentials'],
      branch: 'main',
      caption: 'The project harness lives in the repository. Personal memory and credentials never leave the machine.',
    },
  },
  context: {
    id: 'context',
    label: 'Context',
    title: "You don't need another spec doc. You need the conversation.",
    paragraphs: [
      'Playbooks. Architecture diagrams. Markdown written by an LLM and filed away.',
      'Lilka keeps memory done right and full chat history — so the context you need is already in the work. The chat is the record. More useful than a summary pretending to be the truth.',
    ],
    tour: {
      caption: 'The file the question pointed at, the agent’s reasoning, and the evidence list it left behind — all in the conversation.',
      alt: 'Lilka conversation showing an attached file, an expanded reasoning block, and a list of evidence with file paths and line numbers.',
    },
  },
  agencies: {
    id: 'agencies',
    label: 'Agencies',
    title: 'Skills guess. Loops hope. Agencies define.',
    punchline: "Your agent doesn't need a group chat.",
    punchlineEmphasis: 'It needs a process.',
    paragraphs: [
      'A skill tries to encode a process. A loop tries to repeat one.',
      'An agency is the process — steps, owners, review, re-run. Out of the abstract and into something you can see, edit, and refine. That is what beats throwing more agents into a room and hoping they figure it out.',
    ],
    tour: {
      caption: 'Dev Task Agency: Collect, Plan, Execute, Review, Commit. The Review gate can send work back to Execute up to three times.',
      alt: 'Lilka agency workflow canvas with five steps connected left to right, and the Review step opened to show its retry settings.',
    },
    docsLink: 'See how agencies work',
  },
  permissions: {
    id: 'permissions',
    label: 'Permissions',
    title: "Your commit agent shouldn't be able to delete your database.",
    body: 'Give each agent exactly the tools it needs — nothing more. Fine-grained, per-agent permissions, set once and enforced every time.',
    tour: {
      caption: 'The Commit Agent’s tool permissions: git commit allowed, git push off, file deletion never enabled.',
      alt: 'Lilka capabilities panel for the Commit Agent showing per-tool switches in the git and filesystem groups.',
    },
  },
  cloud: {
    id: 'cloud',
    label: 'Cloud',
    title: 'Run it local. Scale when it matters.',
    paragraphs: [
      'Trigger trusted agencies from webhooks, alerts, and schedules — when Lilka Cloud is ready.',
      'Local, with your own keys or via ACP. Same model as the agents you already run on your machine.',
    ],
    badge: 'Coming soon — not available yet',
    notifyLink: 'Get notified when Cloud launches',
    diagram: {
      local: 'Your machine',
      localDetail: 'Your keys, or a coding agent over ACP',
      cloud: 'Lilka Cloud',
      cloudDetail: 'Same agencies, triggered by webhooks, alerts and schedules',
      flow: ['alert', 'agency', 'resolved'],
      caption: 'Local today. The same agencies, run on a trigger, when Cloud launches.',
    },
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
  tourNote: 'Recorded from the real Lilka desktop app',
  tourControls: { play: 'Play', pause: 'Pause' },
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
