import { describe, expect, it } from 'bun:test';
import {
  ONBOARDING_COMPLETION_MIGRATION_ID,
  OnboardingCompletionMigrationSeed,
} from '@/server/lilka/user-settings/outbound/seed/onboarding-completion-migration.seed';

type Query = { sql: string; params?: unknown[] };

function buildManager(options: { alreadyApplied?: boolean; existingColumns?: string[] }) {
  const queries: Query[] = [];
  const manager = {
    query: async (sql: string, params?: unknown[]) => {
      queries.push({ sql, params });
      if (sql.includes('SELECT id FROM lilka_schema_migration')) return options.alreadyApplied ? [{ id: ONBOARDING_COMPLETION_MIGRATION_ID }] : [];
      if (sql.includes('PRAGMA table_info')) return (options.existingColumns ?? []).map((name) => ({ name }));
      return [];
    },
  };
  const dataSource = { transaction: async (callback: (value: typeof manager) => Promise<void>) => callback(manager) };
  return { queries, dataSource };
}

describe('OnboardingCompletionMigrationSeed', () => {
  // ONB-01/ONB-08: the flag column must exist and default to not-completed (0/false)
  // so the prompt shows once and the preference persists across workspaces.
  it('adds the onboardingCompleted column with a false default and records the migration id', async () => {
    const { queries, dataSource } = buildManager({ existingColumns: [] });

    await new OnboardingCompletionMigrationSeed(dataSource as never).run();

    expect(queries.some(({ sql }) => sql.includes('ADD COLUMN "onboardingCompleted"') && sql.includes('DEFAULT 0'))).toBe(true);
    expect(queries.some(({ params }) => params?.[0] === ONBOARDING_COMPLETION_MIGRATION_ID)).toBe(true);
  });

  it('is idempotent: skips all writes when the migration id is already recorded', async () => {
    const { queries, dataSource } = buildManager({ alreadyApplied: true });

    await new OnboardingCompletionMigrationSeed(dataSource as never).run();

    expect(queries.some(({ sql }) => sql.includes('ADD COLUMN'))).toBe(false);
    expect(queries.some(({ sql }) => sql.includes('INSERT INTO lilka_schema_migration'))).toBe(false);
  });

  it('does not re-add the column when it already exists but still records the migration', async () => {
    const { queries, dataSource } = buildManager({ existingColumns: ['onboardingCompleted'] });

    await new OnboardingCompletionMigrationSeed(dataSource as never).run();

    expect(queries.some(({ sql }) => sql.includes('ADD COLUMN'))).toBe(false);
    expect(queries.some(({ params }) => params?.[0] === ONBOARDING_COMPLETION_MIGRATION_ID)).toBe(true);
  });
});
