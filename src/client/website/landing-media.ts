/**
 * High-resolution 3D studio assets for the Lilka landing page.
 * Each visual is stored as WebP (primary) + PNG (fallback) in public/assets/landing/
 * with seamless #0B0D10 obsidian edge blending.
 */
export const landingVisualKeys = ['hero', 'transparency', 'tools', 'lines', 'dotagents'] as const;
export type LandingVisualKey = (typeof landingVisualKeys)[number];

export type LandingVisualAsset = {
  webp: string;
  png: string;
  width: number;
  height: number;
};

export const landingVisuals: Record<LandingVisualKey, LandingVisualAsset> = {
  hero: {
    webp: '/assets/landing/hero-modular.webp',
    png: '/assets/landing/hero-modular.png',
    width: 1152,
    height: 864,
  },
  transparency: {
    webp: '/assets/landing/transparency-layers.webp',
    png: '/assets/landing/transparency-layers.png',
    width: 1152,
    height: 864,
  },
  tools: {
    webp: '/assets/landing/tools-rail.webp',
    png: '/assets/landing/tools-rail.png',
    width: 1152,
    height: 864,
  },
  lines: {
    webp: '/assets/landing/lines-stations.webp',
    png: '/assets/landing/lines-stations.png',
    width: 1344,
    height: 560,
  },
  dotagents: {
    webp: '/assets/landing/dotagents-network.webp',
    png: '/assets/landing/dotagents-network.png',
    width: 1152,
    height: 864,
  },
};
