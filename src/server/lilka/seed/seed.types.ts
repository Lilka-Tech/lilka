export const SEEDERS_TOKEN = 'SEEDERS' as const;

export type SeedScope = 'users' | 'skills' | 'agents' | 'agencies' | 'marketplace' | null;

export interface SeedOptions {
  only: SeedScope;
  clear: boolean;
}

export interface Seeder {
  readonly name: string;
  readonly scope: Exclude<SeedScope, null>;
  run(): Promise<void>;
  clear(): Promise<void>;
}
