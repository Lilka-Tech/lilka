export const LILKA_BRAND_COLORS = {
  chartreuse: '#CBD500',
  moss: '#386641',
  black: '#000000',
  offWhite: '#F2F2F2',
  white: '#FFFFFF',
} as const;

export interface LilkaVectorPath {
  readonly id: string;
  readonly d: string;
}

export const LILKA_MARK_VIEWBOX = '0 0 64 64';
export const LILKA_MARK_RADIUS = 8;

export const LILKA_MARK_PATHS: readonly LilkaVectorPath[] = [
  {
    id: 'lk-stem',
    d: 'M 10.058 12.474 L 17.374 12.462 L 17.374 39.211 C 17.374 39.211 15.941 48.184 24.923 43.167 L 44.468 23.227 L 53.358 23.222 L 30.554 47.080 C 30.554 47.080 24.995 51.943 19.302 51.523 C 13.609 51.104 9.314 46.153 10.058 41.120 Z M 10.058 12.474',
  },
  {
    id: 'lk-leg',
    d: 'M 41.644 35.478 L 53.957 51.106 L 44.551 51.525 L 34.071 39.211 Z',
  },
  {
    id: 'lk-bar',
    d: 'M 33.071 31.922 L 25.581 39.211 L 25.549 12.474 L 33.071 12.474 L 33.071 30.605 Z',
  },
];

export const LILKA_WORDMARK_VIEWBOX = '0 0 274 126';

export const LILKA_WORDMARK_PATHS: readonly LilkaVectorPath[] = [
  {
    id: 'l-first',
    d: 'M 13.727 118.996 L 20.434 118.996 L 20.434 0.590 L 0.957 0.590 L 0.957 106.223 C 0.957 113.277 6.676 118.996 13.727 118.996 Z',
  },
  {
    id: 'i-stem',
    d: 'M 41.043 118.996 L 60.519 118.996 L 60.519 70.235 L 41.043 70.235 Z',
  },
  {
    id: 'i-dot',
    d: 'M 61.281 52.149 C 61.281 57.949 56.582 62.649 50.781 62.649 C 44.984 62.649 40.281 57.949 40.281 52.149 C 40.281 46.348 44.984 41.649 50.781 41.649 C 56.582 41.649 61.281 46.348 61.281 52.149 Z',
  },
  {
    id: 'lk-stem',
    d: 'M 71.570 0.629 L 94.699 0.590 L 94.699 85.160 C 94.699 85.160 90.168 113.524 118.566 97.664 L 180.359 34.617 L 208.461 34.606 L 136.371 110.035 C 136.371 110.035 118.793 125.410 100.793 124.086 C 82.793 122.758 69.215 107.106 71.570 91.192 Z',
  },
  {
    id: 'lk-leg',
    d: 'M 171.430 73.352 L 210.359 122.762 L 180.621 124.086 L 147.488 85.156 Z',
  },
  {
    id: 'lk-bar',
    d: 'M 144.328 62.110 L 120.644 85.160 L 120.547 0.629 L 144.328 0.629 L 144.328 57.949 Z',
  },
  {
    id: 'a-bowl',
    d: 'M 271.406 80.844 C 271.406 103.285 255.656 121.481 236.227 121.481 C 216.793 121.481 201.043 103.285 201.043 80.844 C 201.043 58.402 216.793 40.207 236.227 40.207 C 255.656 40.207 271.406 58.402 271.406 80.844 Z',
  },
  {
    id: 'a-stem',
    d: 'M 273.043 122.895 L 254.609 122.895 L 254.609 38.793 L 273.043 38.793 Z',
  },
];

export type LilkaMarkTone = 'chartreuse' | 'dark' | 'mono' | 'moss' | 'light' | 'white';

export const LILKA_MARK_TONES: Record<LilkaMarkTone, { readonly bg: string; readonly fg: string; readonly border: string | null }> = {
  chartreuse: { bg: LILKA_BRAND_COLORS.chartreuse, fg: LILKA_BRAND_COLORS.moss, border: null },
  dark: { bg: LILKA_BRAND_COLORS.black, fg: LILKA_BRAND_COLORS.chartreuse, border: LILKA_BRAND_COLORS.chartreuse },
  mono: { bg: LILKA_BRAND_COLORS.black, fg: LILKA_BRAND_COLORS.white, border: LILKA_BRAND_COLORS.white },
  moss: { bg: LILKA_BRAND_COLORS.moss, fg: LILKA_BRAND_COLORS.black, border: null },
  light: { bg: LILKA_BRAND_COLORS.offWhite, fg: LILKA_BRAND_COLORS.chartreuse, border: null },
  white: { bg: LILKA_BRAND_COLORS.white, fg: LILKA_BRAND_COLORS.black, border: null },
};
