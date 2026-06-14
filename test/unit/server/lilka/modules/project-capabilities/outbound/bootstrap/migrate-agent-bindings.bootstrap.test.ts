import { describe, expect, it } from 'bun:test';
import { AgentBindingsMigrationBootstrap } from '@/server/lilka/project-capabilities/outbound/bootstrap/agent-bindings-migration.bootstrap';

describe('AgentBindingsMigrationBootstrap', () => {
  it('runs migration on application bootstrap', async () => {
    let executed = false;
    const bootstrap = new AgentBindingsMigrationBootstrap(
      { info: () => {}, warn: () => {} } as any,
      {
        execute: async () => {
          executed = true;
          return { migratedAgents: 1, migratedBindings: 2, removedMcpPermissions: 1 };
        },
      } as any,
    );

    await bootstrap.onApplicationBootstrap();

    expect(executed).toBe(true);
  });
});
