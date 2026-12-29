/**
 * Real 2x desktop screenshots captured from the Lilka app running on the isolated
 * `harness-engineer` demo repository via `src/infrastructure/repo/scripts/website/screenshots/capture.mjs`.
 * Each visual is stored as WebP (primary) + PNG (fallback) in public/images/.
 */
export const landingVisualKeys = ['hero', 'transparency', 'tools', 'dotagents'] as const;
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
  transparency: {
    webp: '/images/lilka-workflow-current.webp',
    png: '/images/lilka-workflow-current.png',
    width: 1440,
    height: 900,
    caption: 'harness-engineer · Project Harness › Lines › Workflow',
  },
  tools: {
    webp: '/images/lilka-hooks-current.webp',
    png: '/images/lilka-hooks-current.png',
    width: 1440,
    height: 900,
    caption: 'harness-engineer · Console › Hooks',
  },
  dotagents: {
    webp: '/images/lilka-git-diff-current.webp',
    png: '/images/lilka-git-diff-current.png',
    width: 1440,
    height: 900,
    caption: 'harness-engineer · Workspace › Git Diff',
  },
};
