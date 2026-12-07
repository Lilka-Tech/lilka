/**
 * Product tours are screencasts of the real Lilka desktop app, recorded by
 * src/infrastructure/repo/scripts/website/tours/record.mjs against the seeded demo instance.
 * Files live in public/assets/tours/<scene>.{mp4,webm,jpg,json}.
 */
export const tourScenes = ['transparency', 'context', 'agencies', 'permissions'] as const;
export type TourScene = (typeof tourScenes)[number];

export const tourAsset = (scene: TourScene, extension: 'mp4' | 'webm' | 'jpg' | 'json') => `/assets/tours/${scene}.${extension}`;

/** Recorded at 1440×900 CSS px, 2× device pixels. */
export const tourFrame = { width: 2880, height: 1800 } as const;
