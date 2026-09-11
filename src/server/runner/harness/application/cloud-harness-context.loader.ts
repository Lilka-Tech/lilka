import { mkdir, mkdtemp, readFile, readdir, rm, writeFile, lstat, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { CloudManifest } from '@/server/api/cloud/domain/cloud-manifest';
import type { CloudModelAdapter, CloudRuntimeSnapshot, CloudToolAdapter } from '@/server/api/cloud/domain/cloud-runtime';
import { CloudPublishedBundleStore } from '@/server/api/cloud/outbound/cloud-published-bundle.store';
import { EgressPolicyService } from '@/server/api/cloud/domain/services/egress-policy.service';
import { SecretVaultPort } from '@/server/api/cloud/domain/services/secret-vault.service';
import type { CloudJobEnvelope } from '@/server/shared/cloud/cloud-job.contract';
import {
  type CloudLilkaBundleRef,
  resolveRuntimeFromHarnessBundle,
} from '@/server/shared/cloud/cloud-lilka-bundle';
import { isSafeHarnessTarEntry, extractHarnessTarArchive } from '@/server/shared/cloud/safe-harness-tar';
import { CloudHarnessToolRegistry } from './cloud-harness-tool-registry';

type ContextRow = {
  snapshot: Record<string, unknown>;
  manifest: Record<string, unknown>;
  policy: Record<string, unknown>;
  bindings: Record<string, string>;
  trigger: Record<string, unknown>;
  publisherId: string;
};

export type CloudHarnessExecutionContext = {
  taskId: string;
  projectId: string;
  agencyId: string;
  manifest: CloudManifest;
  snapshot: CloudRuntimeSnapshot | null;
  input: unknown;
  model: CloudModelAdapter;
  tools: Map<string, CloudToolAdapter>;
  bundleRef?: CloudLilkaBundleRef;
  publisherId: string;
  secrets: Record<string, string>;
  allowedHosts: string[];
  knownSecrets: string[];
};

@Injectable()
export class CloudHarnessContextLoader {
  constructor(
    private readonly database: DataSource,
    private readonly vault: SecretVaultPort,
    private readonly egress: EgressPolicyService,
    private readonly toolRegistry: CloudHarnessToolRegistry,
    @Optional() private readonly bundles: CloudPublishedBundleStore | null,
  ) {}

  async load(job: CloudJobEnvelope): Promise<CloudHarnessExecutionContext> {
    const taskRows = (await this.database.query(`SELECT id, "projectId", "agencyId" FROM cloud_task WHERE "cloudRunId" = $1 LIMIT 1`, [
      job.runId,
    ])) as Array<{ id: string; projectId: string; agencyId: string }>;
    const task = taskRows[0];
    if (!task) throw new Error('Cloud task mirror is unavailable for harness session');

    const rows = (await this.database.query(
      `SELECT a.snapshot, a.manifest, a."publisherId", rev.policy, rev.bindings, r.trigger
         FROM cloud_run r JOIN cloud_deployment_revision rev ON rev.id = r."deploymentRevisionId"
         JOIN cloud_artifact a ON a.digest = r."artifactDigest"
        WHERE r.id = $1 AND r."tenantId" = $2 AND rev.id = $3 AND a.digest = $4
          AND a.status = 'approved' AND a."suspendedAt" IS NULL LIMIT 1`,
      [job.runId, job.tenantId, job.deploymentRevisionId, job.artifactDigest],
    )) as ContextRow[];
    const row = rows[0];
    if (!row) throw new Error('Pinned execution snapshot is unavailable');

    const manifest = row.manifest as unknown as CloudManifest;
    const secrets: Record<string, string> = {};
    for (const name of manifest.secrets ?? []) {
      const secretId = row.bindings[name];
      if (!secretId) throw new Error(`Missing required secret binding: ${name}`);
      const secretRows = (await this.database.query(
        `SELECT "vaultRef" FROM cloud_secret_metadata WHERE id = $1 AND "tenantId" = $2 AND status = 'active' LIMIT 1`,
        [secretId, job.tenantId],
      )) as Array<{ vaultRef: string }>;
      if (!secretRows[0]) throw new Error(`Secret binding is unavailable: ${name}`);
      secrets[name] = await this.vault.get(secretRows[0].vaultRef);
    }

    const bundleRef = row.snapshot.bundle as CloudLilkaBundleRef | undefined;
    const snapshot = bundleRef
      ? null
      : this.runtimeSnapshot((row.snapshot.target as Record<string, unknown>) ?? {});

    const modelPolicy = row.policy.model as { baseUrl?: string; model?: string; secretName?: string } | undefined;
    if (!modelPolicy?.baseUrl || !modelPolicy.model || !modelPolicy.secretName) throw new Error('Harness model policy is incomplete');
    const apiKey = secrets[modelPolicy.secretName];
    if (!apiKey) throw new Error('Harness model credential is unavailable');
    const allowedHosts = manifest.network?.allowHosts ?? [];
    const endpoint = await this.egress.assertAllowed(new URL('/v1/chat/completions', modelPolicy.baseUrl).toString(), allowedHosts);
    const model: CloudModelAdapter = {
      generate: (request) => this.generate(endpoint, modelPolicy.model!, apiKey, request.system, request.prompt, request.signal),
    };

    return {
      taskId: task.id,
      projectId: task.projectId,
      agencyId: task.agencyId,
      manifest,
      snapshot: snapshot as CloudRuntimeSnapshot,
      input: await this.resolveInput(job.tenantId, row.trigger),
      model,
      tools: new Map(),
      bundleRef,
      publisherId: row.publisherId,
      secrets,
      allowedHosts,
      knownSecrets: Object.values(secrets),
    };
  }

  async buildTools(workspaceRef: string, context: Pick<CloudHarnessExecutionContext, 'manifest' | 'secrets'>): Promise<Map<string, CloudToolAdapter>> {
    return this.toolRegistry.load({
      workspaceRoot: join(workspaceRef, 'root'),
      manifest: context.manifest,
      secrets: context.secrets,
    });
  }

  async resolveSnapshotFromWorkspace(workspaceRef: string, target: CloudManifest['target']): Promise<CloudRuntimeSnapshot> {
    const files = await this.readHarnessTree(join(workspaceRef, 'root'));
    return resolveRuntimeFromHarnessBundle(files, target);
  }

  async materializeBundle(bundleRef: CloudLilkaBundleRef, publisherId: string): Promise<string> {
    if (!this.bundles) throw new Error('Published bundle store is unavailable');
    const bytes = await this.bundles.read(bundleRef, publisherId);
    const workspaceRef = await mkdtemp(join(tmpdir(), 'lilka-cloud-harness-'));
    const archive = join(workspaceRef, 'bundle.tar.gz');
    const root = join(workspaceRef, 'root');
    await writeFile(archive, bytes, { mode: 0o600 });
    await mkdir(root, { recursive: true });
    await extractHarnessTarArchive(archive, root);
    return workspaceRef;
  }

  private async resolveBundleSnapshot(bundleRef: CloudLilkaBundleRef, manifest: CloudManifest, publisherId: string): Promise<CloudRuntimeSnapshot> {
    if (!this.bundles) throw new Error('Pinned harness bundle is unavailable');
    const bytes = await this.bundles.read(bundleRef, publisherId);
    const files = await this.readHarnessBytes(bytes);
    return resolveRuntimeFromHarnessBundle(files, manifest.target);
  }

  private async readHarnessBytes(bytes: Uint8Array) {
    const workspace = await mkdtemp(join(tmpdir(), 'lilka-bundle-read-'));
    const archive = join(workspace, 'bundle.tar.gz');
    const root = join(workspace, 'root');
    try {
      await writeFile(archive, bytes, { mode: 0o600 });
      await mkdir(root, { recursive: true });
      await extractHarnessTarArchive(archive, root);
      return this.readHarnessTree(root);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  }

  private async readHarnessTree(root: string, prefix = ''): Promise<Map<string, Buffer>> {
    const files = new Map<string, Buffer>();
    const directory = prefix ? join(root, prefix) : root;
    const rootReal = await realpath(root);
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolute = join(root, relative);
      const stats = await lstat(absolute);
      if (stats.isSymbolicLink()) throw new Error(`Harness workspace contains symbolic links: ${relative}`);
      if (entry.isDirectory()) {
        for (const [path, body] of await this.readHarnessTree(root, relative)) files.set(path, body);
        continue;
      }
      if (entry.isFile()) {
        const canonical = await realpath(absolute);
        if (!canonical.startsWith(`${rootReal}/`) && canonical !== rootReal) {
          throw new Error(`Harness workspace file escapes root: ${relative}`);
        }
        files.set(relative.replace(/\\/g, '/'), await readFile(absolute));
      }
    }
    return files;
  }

  private runtimeSnapshot(target: Record<string, unknown>): CloudRuntimeSnapshot {
    const systemPrompt = typeof target.systemPrompt === 'string' ? target.systemPrompt : typeof target.prompt === 'string' ? target.prompt : undefined;
    const steps = Array.isArray(target.steps) ? target.steps : systemPrompt ? [{ id: 'agent', prompt: systemPrompt }] : [];
    if (!systemPrompt || !steps.length) throw new Error('Cloud snapshot does not contain a portable agent or agency runtime');
    return { kind: target.kind === 'agency' ? 'agency' : 'agent', systemPrompt, steps: steps as CloudRuntimeSnapshot['steps'] };
  }

  private async resolveInput(tenantId: string, trigger: Record<string, unknown>): Promise<unknown> {
    if (trigger.payload !== undefined) return trigger.payload;
    if (typeof trigger.sourceId !== 'string') throw new Error('Cloud run input is unavailable');
    const rows = (await this.database.query(
      `SELECT "canonicalInput" FROM cloud_webhook_delivery WHERE id = $1 AND "tenantId" = $2 AND "canonicalInput" IS NOT NULL LIMIT 1`,
      [trigger.sourceId, tenantId],
    )) as Array<{ canonicalInput: unknown }>;
    if (!rows[0]) throw new Error('Cloud webhook input is unavailable');
    return rows[0].canonicalInput;
  }

  private async generate(endpoint: URL, model: string, apiKey: string, system: string, prompt: string, signal?: AbortSignal) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
      }),
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`Model provider request failed (${response.status})`);
    const body = (await response.json()) as { choices?: Array<{ message?: { content?: string } }>; usage?: Record<string, number> };
    const text = body.choices?.[0]?.message?.content;
    if (typeof text !== 'string') throw new Error('Model provider returned an invalid response');
    return { text, usage: body.usage };
  }
}
