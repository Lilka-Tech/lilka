export const SEEDERS_TOKEN = 'SEEDERS' as const;

export type SeedScope = 'users' | 'skills' | 'agents' | 'agencies' | 'marketplace' | null;

export interface SeedOptions {
  only: SeedScope;
  clear: boolean;
}

export interface Seeder {
  /** Nome humano usado em logs. */
  readonly name: string;
  /** Scope que este seeder responde. Se `only` for esse scope (ou `null`), roda. */
  readonly scope: Exclude<SeedScope, null>;
  /** Cria/atualiza entidades idempotentemente. */
  run(): Promise<void>;
  /** Remove entidades criadas por este seeder. Chamado quando `--clear`. */
  clear(): Promise<void>;
}
