import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import * as path from 'node:path';
import { createTRPCClient, httpLink } from '@trpc/client';
import { createE2EApp, e2eModules } from './setup';

const stubAgentPath = path.join(__dirname, 'fixtures/acp-stub-agent.mjs');

let app: any;
let baseUrl: string;
let trpc: any;

beforeAll(async () => {
  ({ app, baseUrl } = await createE2EApp([e2eModules.acps, e2eModules.tools]));

  trpc = createTRPCClient<any>({
    links: [httpLink({ url: `${baseUrl}/trpc` })],
  });
});

afterAll(async () => {
  await app.close();
});

describe('ACP registry E2E', () => {
  it('returns a non-empty catalog that includes kiro-cli', async () => {
    const registry = await trpc.acpRouter.queryAcpRegistry.query();

    expect(registry.version).toBeTruthy();
    expect(Array.isArray(registry.agents)).toBe(true);
    expect(registry.agents.length).toBeGreaterThan(0);

    const kiro = registry.agents.find((agent: { id: string }) => agent.id === 'kiro-cli');
    expect(kiro).toBeDefined();
    expect(kiro.name).toBe('Kiro');
    expect(kiro.featured).toBe(false);
    expect(kiro.distributionType).toBe('path');
  });

  it('creates a manual provider and tests it with the stub ACP agent', async () => {
    const provider = await trpc.acpRouter.createAcpProvider.mutate({
      name: 'E2E Stub ACP',
      command: process.execPath,
      args: [stubAgentPath],
    });

    expect(provider.id).toBeDefined();
    expect(provider.command).toBe(process.execPath);
    expect(provider.args).toEqual([stubAgentPath]);

    const testResult = await trpc.acpRouter.testAcpProvider.mutate({ id: provider.id });

    expect(testResult.ok).toBe(true);
    expect(testResult.provider.lastTestStatus).toBe('ok');
    expect(testResult.provider.lastTestError).toBeNull();
    expect(testResult.modes?.currentModeId).toBe('default');
  });
});
