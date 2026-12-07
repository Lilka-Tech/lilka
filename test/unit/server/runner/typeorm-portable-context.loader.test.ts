import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DataSource } from 'typeorm';
import { CloudPublishedBundleStore } from '@/server/apps/coding-agents/cloud/outbound/cloud-published-bundle.store';
import { TypeOrmPortableContextLoader } from '@/server/apps/coding-agents/runner/outbound/typeorm-portable-context.loader';
import { packHarnessDirectory } from '@/server/shared/cloud/cloud-lilka-bundle';

const cleanup: string[] = [];
afterEach(async () => {
  for (const directory of cleanup.splice(0)) await rm(directory, { recursive: true, force: true });
});

async function harnessArchive() {
  const root = await mkdtemp(join(tmpdir(), 'lilka-runner-bundle-'));
  cleanup.push(root);
  const storeRoot = await mkdtemp(join(tmpdir(), 'lilka-runner-store-'));
  cleanup.push(storeRoot);
  await mkdir(join(root, 'resources/agencies'), { recursive: true });
  await mkdir(join(root, 'resources/agents'), { recursive: true });
  await writeFile(
    join(root, 'manifest.yaml'),
    `schemaVersion: 2
project:
  id: qa
  name: QA
resources:
  agency:
    - id: incident
      path: resources/agencies/incident.yaml
  agent:
    - id: triage
      path: resources/agents/triage.yaml
`,
  );
  await writeFile(
    join(root, 'resources/agents/triage.yaml'),
    `ref: agent:triage
name: Triage
systemPrompt: Analyze the alert
`,
  );
  await writeFile(
    join(root, 'resources/agencies/incident.yaml'),
    `ref: agency:incident
name: Incident
description: incident agency
entryStepRef: step:triage
steps:
  - ref: step:triage
    name: Triage
    description: Triage from bundle
    agentRef: agent:triage
    allowedNextStepRefs: []
    maxRetries: 0
`,
  );
  const archive = await packHarnessDirectory(root);
  const bundles = new CloudPublishedBundleStore(storeRoot);
  const bundle = await bundles.put('tenant-a', archive);
  return { bundles, bundle };
}

describe('TypeOrmPortableContextLoader', () => {
  it('prefers harness bundle runtime when snapshot references a stored archive', async () => {
    const { bundles, bundle } = await harnessArchive();
    const loader = new TypeOrmPortableContextLoader(
      {
        query: async (sql: string) => {
          if (sql.includes('cloud_secret_metadata')) return [{ vaultRef: 'vault:1' }];
          return [
            {
              snapshot: {
                bundle,
                target: {
                  kind: 'agency',
                  systemPrompt: 'json fallback',
                  entryStepId: 'json-step',
                  steps: [{ id: 'json-step', prompt: 'json prompt' }],
                },
              },
              manifest: {
                target: { kind: 'agency', id: 'agency:incident' },
                secrets: ['MODEL_API_KEY'],
                tools: [],
                network: { allowHosts: ['api.openai.com'] },
              },
              publisherId: 'tenant-a',
              policy: { model: { baseUrl: 'https://api.openai.com', model: 'gpt-test', secretName: 'MODEL_API_KEY' } },
              bindings: { MODEL_API_KEY: 'secret-1' },
              trigger: { payload: { alert: 1 } },
            },
          ];
        },
      } as DataSource,
      { get: async () => 'token-value' },
      { assertAllowed: async (url: string) => new URL(url) },
      bundles,
    );
    const context = await loader.load({
      schemaVersion: 1,
      runId: 'run-1',
      tenantId: 'tenant-a',
      deploymentRevisionId: 'revision-1',
      artifactDigest: 'sha256:abc',
      inputRef: 'inline:test',
      workloadSecretTokenRef: null,
      limits: { deadline: new Date(Date.now() + 1_000).toISOString(), durationMs: 1_000, memoryMiB: 1, cpuMillis: 1, allowedHosts: [] },
      priority: 0,
      correlationId: 'correlation-1',
    });
    expect(context.snapshot.entryStepId).toBe('step:triage');
    expect(context.snapshot.steps[0]?.prompt).toBe('Triage from bundle');
    expect(context.input).toEqual({ alert: 1 });
  });

  it('rejects agency snapshots without a harness bundle', async () => {
    const loader = new TypeOrmPortableContextLoader(
      {
        query: async (sql: string) => {
          if (sql.includes('cloud_secret_metadata')) return [{ vaultRef: 'vault:1' }];
          return [
            {
              snapshot: {
                target: {
                  kind: 'agency',
                  systemPrompt: 'json fallback',
                  entryStepId: 'json-step',
                  steps: [{ id: 'json-step', prompt: 'json prompt' }],
                },
              },
              manifest: {
                target: { kind: 'agency', id: 'agency:incident' },
                secrets: ['MODEL_API_KEY'],
                tools: [],
                network: { allowHosts: ['api.openai.com'] },
              },
              publisherId: 'tenant-a',
              policy: { model: { baseUrl: 'https://api.openai.com', model: 'gpt-test', secretName: 'MODEL_API_KEY' } },
              bindings: { MODEL_API_KEY: 'secret-1' },
              trigger: { payload: { alert: 1 } },
            },
          ];
        },
      } as DataSource,
      { get: async () => 'token-value' },
      { assertAllowed: async (url: string) => new URL(url) },
      null,
    );
    await expect(
      loader.load({
        schemaVersion: 1,
        runId: 'run-agency-json',
        tenantId: 'tenant-a',
        deploymentRevisionId: 'revision-1',
        artifactDigest: 'sha256:abc',
        inputRef: 'inline:test',
        workloadSecretTokenRef: null,
        limits: { deadline: new Date(Date.now() + 1_000).toISOString(), durationMs: 1_000, memoryMiB: 1, cpuMillis: 1, allowedHosts: [] },
        priority: 0,
        correlationId: 'correlation-agency-json',
      }),
    ).rejects.toThrow('Agency cloud artifacts require a harness bundle');
  });

  it('falls back to JSON snapshot when no bundle is present', async () => {
    const loader = new TypeOrmPortableContextLoader(
      {
        query: async (sql: string) => {
          if (sql.includes('cloud_secret_metadata')) return [{ vaultRef: 'vault:1' }];
          return [
            {
              snapshot: {
                target: {
                  kind: 'agent',
                  systemPrompt: 'json agent',
                  steps: [{ id: 'agent', prompt: 'json agent' }],
                },
              },
              manifest: { target: { kind: 'agent', id: 'agent:triage' }, secrets: ['MODEL_API_KEY'], tools: [], network: { allowHosts: ['api.openai.com'] } },
              publisherId: 'tenant-a',
              policy: { model: { baseUrl: 'https://api.openai.com', model: 'gpt-test', secretName: 'MODEL_API_KEY' } },
              bindings: { MODEL_API_KEY: 'secret-1' },
              trigger: { payload: { ok: true } },
            },
          ];
        },
      } as DataSource,
      { get: async () => 'token-value' },
      { assertAllowed: async (url: string) => new URL(url) },
      null,
    );
    const context = await loader.load({
      schemaVersion: 1,
      runId: 'run-2',
      tenantId: 'tenant-a',
      deploymentRevisionId: 'revision-1',
      artifactDigest: 'sha256:abc',
      inputRef: 'inline:test',
      workloadSecretTokenRef: null,
      limits: { deadline: new Date(Date.now() + 1_000).toISOString(), durationMs: 1_000, memoryMiB: 1, cpuMillis: 1, allowedHosts: [] },
      priority: 0,
      correlationId: 'correlation-2',
    });
    expect(context.snapshot.systemPrompt).toBe('json agent');
  });

  it('fails closed when bundle reference is present but storage is unavailable', async () => {
    const { bundle } = await harnessArchive();
    const loader = new TypeOrmPortableContextLoader(
      {
        query: async (sql: string) => {
          if (sql.includes('cloud_secret_metadata')) return [{ vaultRef: 'vault:1' }];
          return [
            {
              snapshot: { bundle, target: {} },
              manifest: { target: { kind: 'agency', id: 'agency:incident' }, secrets: ['MODEL_API_KEY'], tools: [] },
              publisherId: 'tenant-a',
              policy: { model: { baseUrl: 'https://api.openai.com', model: 'gpt-test', secretName: 'MODEL_API_KEY' } },
              bindings: { MODEL_API_KEY: 'secret-1' },
              trigger: { payload: {} },
            },
          ];
        },
      } as DataSource,
      { get: async () => 'token-value' },
      { assertAllowed: async (url: string) => new URL(url) },
      null,
    );
    await expect(
      loader.load({
        schemaVersion: 1,
        runId: 'run-3',
        tenantId: 'tenant-a',
        deploymentRevisionId: 'revision-1',
        artifactDigest: 'sha256:abc',
        inputRef: 'inline:test',
        workloadSecretTokenRef: null,
        limits: { deadline: new Date(Date.now() + 1_000).toISOString(), durationMs: 1_000, memoryMiB: 1, cpuMillis: 1, allowedHosts: [] },
        priority: 0,
        correlationId: 'correlation-3',
      }),
    ).rejects.toThrow('Pinned harness bundle is unavailable');
  });
});
