export const landingVisualKeys = ['hero', 'workflow', 'hooks', 'gitDiff', 'workspace', 'knowledge', 'models', 'ambient'] as const;
export type LandingVisualKey = (typeof landingVisualKeys)[number];

export type LandingVisualAsset = {
  webp: string;
  png: string;
  width: number;
  height: number;
  caption: string;
};

export const landingVisuals: Record<LandingVisualKey, LandingVisualAsset> = {
  hero: {
    webp: '/images/lilka-lines-current.webp',
    png: '/images/lilka-lines-current.png',
    width: 1440,
    height: 900,
    caption: 'harness-engineer · Workspace › Lines',
  },
  workflow: {
    webp: '/images/lilka-workflow-current.webp',
    png: '/images/lilka-workflow-current.png',
    width: 1440,
    height: 900,
    caption: 'harness-engineer · Project Harness › Lines › Workflow',
  },
  hooks: {
    webp: '/images/lilka-hooks-current.webp',
    png: '/images/lilka-hooks-current.png',
    width: 1440,
    height: 900,
    caption: 'harness-engineer · Console › Hooks',
  },
  gitDiff: {
    webp: '/images/lilka-git-diff-current.webp',
    png: '/images/lilka-git-diff-current.png',
    width: 1440,
    height: 900,
    caption: 'harness-engineer · Workspace › Git Diff',
  },
  workspace: {
    webp: '/images/lilka-workspace-current.webp',
    png: '/images/lilka-workspace-current.png',
    width: 1440,
    height: 900,
    caption: 'harness-engineer · Workspace › Files & Editor',
  },
  knowledge: {
    webp: '/images/lilka-knowledge-current.webp',
    png: '/images/lilka-knowledge-current.png',
    width: 1440,
    height: 900,
    caption: 'harness-engineer · Project Harness › Knowledge',
  },
  models: {
    webp: '/images/lilka-models-current.webp',
    png: '/images/lilka-models-current.png',
    width: 1440,
    height: 900,
    caption: 'Console › Models',
  },
  ambient: {
    webp: '/images/lilka-ambient-current.webp',
    png: '/images/lilka-ambient-current.png',
    width: 1440,
    height: 900,
    caption: 'Settings › Handoff & Ambient (macOS)',
  },
};
