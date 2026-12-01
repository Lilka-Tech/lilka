export const landingCopy = {
  nav: {
    company: 'Company',
    product: 'Product',
    howItWorks: 'How it works',
    inspect: 'Inspect',
    compose: 'Compose',
    security: 'Security',
  },
  hero: {
    title: 'Turn how you want things to work into systems that actually run.',
    subtitle: 'Tell Lilka how you want something to work. Lilka turns it into an agentic system — and runs it.',
    trustCue: 'No magic. See, control, and refine how it works.',
    ctaSecondary: 'How it works',
    // The hero scene is calm water with translucent blocks resting on it — calm, transparency,
    // contained power (the brand's Calm Systems direction).
    stageCaption: 'Calm systems for real work. From intent to impact.',
  },
  // 1. Abstract → system
  intent: {
    id: 'intent',
    label: 'From intent to system',
    title: 'You describe how it should work. Lilka builds the system that does it.',
    paragraphs: [
      'Most tools hand you a chat box and hope. You end up re-explaining the same process every time, to something that forgets it by morning.',
      'In Lilka a plain description becomes a defined system: the steps, who owns each one, when to review, and when it is done. Scattered intent, aligned into something that runs.',
    ],
  },
  // 2. Show the product
  product: {
    id: 'product',
    label: 'The product',
    title: 'A workspace, not a wrapper.',
    paragraphs: ['Chat with agents, give them a real project, and watch what they do — the actual desktop app, not a concept render.'],
    shots: [
      {
        src: '/images/lilka-chat-current.png',
        alt: 'Lilka desktop chat working inside a real project, with the tool-call trail expanded.',
        caption: 'Chat and project work',
      },
      {
        src: '/images/lilka-agents-current.png',
        alt: 'Lilka agent configuration screen showing models, tools, skills, and permissions.',
        caption: 'Agent configuration',
      },
      { src: '/images/lilka-harness-current.png', alt: 'Lilka multi-agent workflow canvas with connected steps.', caption: 'Multi-agent workflows' },
    ],
  },
  // 3. Agency
  agency: {
    id: 'agency',
    label: 'Agency',
    title: 'An agency is a process — not a group chat.',
    punchline: "Your agent doesn't need a room full of other agents.",
    punchlineEmphasis: 'It needs a process it follows every time.',
    figureCaption: 'Scattered steps align into one structure — the process the agency runs every time.',
    paragraphs: [
      'A skill tries to encode a process. A loop tries to repeat one. An agency is the process itself: steps, owners, a review gate, and a re-run when the review sends work back.',
      'You can see it, edit it, and refine it — instead of throwing more agents into a room and hoping they sort it out.',
    ],
    tour: {
      caption: 'Dev Task Agency: Collect, Plan, Execute, Review, Commit. The Review gate can send work back to Execute up to three times.',
      alt: 'Lilka agency workflow canvas with five steps connected left to right, and the Review step opened to show its retry settings.',
    },
  },
  // 4. Teach by doing
  teach: {
    id: 'teach',
    label: 'Teach by doing',
    title: "You don't have to know the workflow first.",
    paragraphs: [
      'You are not required to map the whole process before you start. Work with Lilka on the real task, correct it in the moment, and the way you want it done becomes part of the system.',
      'The process you keep is the one you actually used — captured from the work, not written up afterwards and filed away.',
    ],
    tour: {
      caption: 'The file the question pointed at, the reasoning, and the evidence it left behind — all in the conversation.',
      alt: 'Lilka conversation showing an attached file, an expanded reasoning block, and a list of evidence with file paths and line numbers.',
    },
  },
  // 5. Inspect & control
  inspect: {
    id: 'inspect',
    label: 'Inspect and control',
    title: "It's not magic. It was just hidden.",
    paragraphs: [
      'The industry sells system prompts, tools, memory, and knowledge like secrets — as if the agent simply knows. Lilka shows the whole of it and lets you set the limits.',
    ],
    facets: [
      { name: 'Models', body: 'The provider and model behind each agent, chosen per agent — not one hidden default.' },
      { name: 'Tools', body: 'Every tool an agent can call, and the exact ones it used, in order.' },
      { name: 'Memory', body: 'What is remembered, kept where you can read and edit it.' },
      { name: 'Knowledge', body: 'The files and context loaded into a task, in plain sight.' },
      { name: 'Permissions', body: 'Fine-grained, per-agent limits, set once and enforced every time.' },
      { name: 'Traces', body: 'The full trail of what ran — the record, not a summary of it.' },
    ],
    tour: {
      caption: "An agent's capabilities, then the full trail of tool calls from its last run.",
      alt: 'Lilka showing an agent capabilities list, then a conversation with the full trail of tool calls expanded.',
    },
    permissionLine: "Your commit agent shouldn't be able to drop your database — so give each agent exactly the tools it needs, nothing more.",
    permissionTour: {
      caption: "The Commit Agent's tool permissions: git commit allowed, git push off, file deletion never enabled.",
      alt: 'Lilka capabilities panel for the Commit Agent showing per-tool switches in the git and filesystem groups.',
    },
  },
  // 6. Compose
  compose: {
    id: 'compose',
    label: 'Compose',
    title: 'Bring your own pieces. Define how they fit.',
    paragraphs: [
      'Providers, engines, advisors, MCP servers, skills, and packages — plug in what you want, then define which agent uses what, in which step.',
      'Plugins are good. Definition and clarity are what actually matter: no pile of capabilities pretending to be intelligence.',
    ],
    pieces: ['Providers', 'Engines', 'Advisors', 'MCP servers', 'Skills', 'Packages'],
  },
  // 7. Share / reuse
  share: {
    id: 'share',
    label: 'Share and reuse',
    title: "Your best setup shouldn't die on one laptop.",
    paragraphs: [
      'Skills in a folder, prompts in someone’s head, a harness that only ran on one machine. Lilka versions and shares the project harness through git — agents, agencies, tools, MCP configuration, and commands.',
      'Your team builds on what already works instead of rebuilding it. Personal memory and credentials stay on your machine, out of the shared snapshot.',
    ],
    diagram: {
      folder: '.agents/',
      entries: ['agents', 'agencies', 'skills', 'tools', 'mcps', 'commands'],
      excluded: ['memory/private', 'credentials'],
      branch: 'main',
      caption: 'The project harness lives in the repository. Personal memory and credentials never leave the machine.',
    },
    marketplaceNote: 'A marketplace to discover and publish agencies, skills, and extensions is on the way.',
  },
  // 8. Trust
  trust: {
    id: 'trust',
    label: 'Trust',
    title: 'Local by default. Clear about the rest.',
    paragraphs: [
      'Lilka runs on your machine, with your own keys or a coding agent over ACP. What leaves your machine, and when, is something you can read — not something you have to take on faith.',
    ],
    link: 'See how it works, end to end',
    linkHref: '/security',
  },
  download: {
    id: 'download',
    title: 'Describe how it should work.',
    titleEmphasis: 'Then watch it run.',
    body: 'Lilka is in developer preview and evolving quickly.',
    button: 'Get Lilka',
  },
  footer: {
    copyright: '© 2026 Lilka Tech',
    documentation: 'Documentation',
    privacy: 'Privacy',
    retention: 'Data retention',
    terms: 'Terms of use',
    security: 'Security',
    contribute: 'Contribute',
    contributors: 'Contributors',
  },
  tourNote: 'Recorded from the real Lilka desktop app',
  tourControls: { play: 'Play', pause: 'Pause' },
} as const;

export const landingSectionOrder = [
  'top',
  landingCopy.intent.id,
  landingCopy.product.id,
  landingCopy.agency.id,
  landingCopy.teach.id,
  landingCopy.inspect.id,
  landingCopy.compose.id,
  landingCopy.share.id,
  landingCopy.trust.id,
  landingCopy.download.id,
] as const;
