export const MARKETPLACE_PUBLISHER_LILKA = 'lilka';
export const MARKETPLACE_PUBLISHER_SKILLS_SH = 'skills-sh';
export const MARKETPLACE_PUBLISHER_OPENVSX = 'openvsx';

export const SEED_SKILL_TARGET_COUNT = 10;

export const SEED_SKILL_SEARCH_QUERIES = ['plan', 'code', 'write', 'review', 'test', 'git', 'debug', 'docs', 'api', 'deploy', 'research', 'summarize'] as const;

export const LIVE_SKILL_SEARCH_QUERIES = SEED_SKILL_SEARCH_QUERIES.slice(0, 2);

export const SEED_THEME_TARGET_COUNT = 10;

export const SEED_THEME_QUERIES = [
  'Dracula',
  'One Dark Pro',
  'Tokyo Night',
  'Catppuccin',
  'Gruvbox',
  'Nord',
  'Solarized',
  'Monokai Pro',
  'Ayu',
  'GitHub Theme',
  'Night Owl',
  'Palenight',
] as const;

export const SEED_ICON_TARGET_COUNT = 10;

export const SEED_ICON_QUERIES = [
  'vscode-icons',
  'material icon theme',
  'Catppuccin Icons',
  'Symbols',
  'Fluent Icons',
  'Monokai Pro Icons',
  'Helium Icon Theme',
  'Bearded Icons',
  'City Lights Icons',
  'Atom One Icons',
  'Material Product Icons',
] as const;
