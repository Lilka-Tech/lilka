import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DOTAGENTS_SCRIPT_TOOLS, renderDefinedToolSource } from '@/server/lilka/tools/outbound/seed/dotagents-script-tools.seed';
import { isDefinedTool } from '@/shared/dotagents-sdk';

describe('request_secrets seeded DotAgents tool', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('compiles to a valid defineTool module and returns a value-free secret_request marker', async () => {
    const seed = DOTAGENTS_SCRIPT_TOOLS.find((tool) => tool.slug === 'request_secrets');
    expect(seed).toBeDefined();

    const dir = await mkdtemp(join(tmpdir(), 'lilka-request-secrets-tool-'));
    tempDirs.push(dir);
    const sdkPath = join(process.cwd(), 'src/shared/dotagents-sdk/index.ts');
    const source = renderDefinedToolSource(seed!).replace("'@dotagents/sdk'", JSON.stringify(sdkPath));
    const filePath = join(dir, 'request_secrets.ts');
    await writeFile(filePath, source, 'utf8');

    const loaded = (await import(filePath)) as { default: unknown };
    expect(isDefinedTool(loaded.default)).toBe(true);
    if (!isDefinedTool(loaded.default)) return;

    const output = (await loaded.default.execute(
      {
        title: 'API credentials',
        reason: 'Required to call Stripe',
        scope: 'project',
        secrets: [
          { key: 'STRIPE_SECRET_KEY', label: 'Stripe Secret', required: true, docsUrl: 'https://dashboard.stripe.com/apikeys' },
          { key: 'STRIPE_WEBHOOK_SECRET', required: false, docsUrl: 'javascript:alert(1)' },
        ],
      },
      {
        actor: { kind: 'agent', id: 'a1', name: 'Lilka', depth: 0 },
        workspace: { projectId: 'proj-1', projectRoot: '/repo', agentsRoot: '/repo/.agents', globalAgentsRoot: '/home/.agents', cwd: '/repo' },
        session: { conversationId: 'c1', taskId: null, runId: null, principal: 'u1' },
        model: { id: 'm', provider: 'p', generateText: async () => ({ text: '' }), generateObject: async () => ({ object: {} }) },
        host: {
          secrets_status: {
            inspect: async () => ({
              scope: 'project' as const,
              targetPath: '/repo/.agents/.env',
              alreadyConfigured: ['STRIPE_WEBHOOK_SECRET'],
              missing: ['STRIPE_SECRET_KEY'],
            }),
          },
        },
        log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
      } as never,
    )) as Record<string, unknown>;

    expect(output.__lilka_render).toBe('secret_request');
    expect(output.scope).toBe('project');
    expect(output.projectId).toBe('proj-1');
    expect(output.targetPath).toBe('/repo/.agents/.env');
    expect(output.status).toBe('awaiting_user');
    expect(output.alreadyConfigured).toEqual(['STRIPE_WEBHOOK_SECRET']);
    expect(output.missing).toEqual(['STRIPE_SECRET_KEY']);
    expect(output.items).toEqual([
      {
        key: 'STRIPE_SECRET_KEY',
        label: 'Stripe Secret',
        required: true,
        docsUrl: 'https://dashboard.stripe.com/apikeys',
      },
      {
        key: 'STRIPE_WEBHOOK_SECRET',
        required: false,
      },
    ]);
  });
});
