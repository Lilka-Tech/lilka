import { Injectable, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SecretVaultPort } from '@/server/api/shared/secrets/secret-vault.service';
import type { CloudManifest } from '@/server/apps/coding-agents/cloud/domain/cloud-manifest';
import type { CloudModelAdapter, CloudRuntimeSnapshot } from '@/server/apps/coding-agents/cloud/domain/cloud-runtime';
import { EgressPolicyService } from '@/server/apps/coding-agents/cloud/domain/services/egress-policy.service';
import { CloudPublishedBundleStore } from '@/server/apps/coding-agents/cloud/outbound/cloud-published-bundle.store';
import type { CloudJobEnvelope } from '@/server/shared/cloud/cloud-job.contract';
import { type CloudLilkaBundleRef, resolveRuntimeFromHarnessBundle, unpackHarnessBundle } from '@/server/shared/cloud/cloud-lilka-bundle';
import { redactCloudValue } from '@/server/shared/cloud/cloud-redaction';
import { type PortableExecutionContext, PortableExecutionContextLoader } from '../domain/portable-runner-execution';

type ContextRow = {
  snapshot: Record<string, unknown>;
  manifest: Record<string, unknown>;
  policy: Record<string, unknown>;
  bindings: Record<string, string>;
  trigger: Record<string, unknown>;
};

@Injectable()
export class TypeOrmPortableContextLoader extends PortableExecutionContextLoader {
  constructor(
    private readonly database: DataSource,
    private readonly vault: SecretVaultPort,
    private readonly egress: EgressPolicyService,
    @Optional() private readonly bundles: CloudPublishedBundleStore | null,
  ) {
    super();
  }
  async load(job: CloudJobEnvelope): Promise<PortableExecutionContext> {
    const rows = (await this.database.query(
      `SELECT a.snapshot, a.manifest, a."publisherId", rev.policy, rev.bindings, r.trigger
         FROM cloud_run r JOIN cloud_deployment_revision rev ON rev.id = r."deploymentRevisionId"
         JOIN cloud_artifact a ON a.digest = r."artifactDigest"
        WHERE r.id = $1 AND r."tenantId" = $2 AND rev.id = $3 AND a.digest = $4
          AND a.status = 'approved' AND a."suspendedAt" IS NULL LIMIT 1`,
      [job.runId, job.tenantId, job.deploymentRevisionId, job.artifactDigest],
    )) as Array<ContextRow & { publisherId: string }>;
    const row = rows[0];
    if (!row) throw new Error('Pinned execution snapshot is unavailable');
    const manifest = row.manifest as unknown as CloudManifest & { secrets?: string[]; tools?: string[]; network?: { allowHosts?: string[] } };
    if ((manifest.tools?.length ?? 0) > 0) throw new Error('Portable runtime tool adapters are not configured');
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
    const snapshot = await this.resolveRuntimeSnapshot(row.snapshot, manifest, row.publisherId);
    const modelPolicy = row.policy.model as { baseUrl?: string; model?: string; secretName?: string } | undefined;
    if (!modelPolicy?.baseUrl || !modelPolicy.model || !modelPolicy.secretName) throw new Error('Portable model policy is incomplete');
    const modelName = modelPolicy.model;
    const apiKey = secrets[modelPolicy.secretName];
    if (!apiKey) throw new Error('Portable model credential is unavailable');
    const allowedHosts = manifest.network?.allowHosts ?? [];
    const endpoint = await this.egress.assertAllowed(new URL('/v1/chat/completions', modelPolicy.baseUrl).toString(), allowedHosts);
    const model: CloudModelAdapter = {
      generate: (request) => this.generate(endpoint, modelName, apiKey, request.system, request.prompt, request.signal),
    };
    return {
      snapshot,
      input: await this.resolveInput(job.tenantId, row.trigger),
      model,
      tools: new Map(),
      emit: (type, payload) => this.appendEvent(job.runId, type, payload, Object.values(secrets)),
    };
  }

  private async resolveRuntimeSnapshot(snapshot: Record<string, unknown>, manifest: CloudManifest, publisherId: string): Promise<CloudRuntimeSnapshot> {
    const bundle = snapshot.bundle as CloudLilkaBundleRef | undefined;
    if (!bundle) {
      if (manifest.target.kind === 'agency') throw new Error('Agency cloud artifacts require a harness bundle');
      return this.runtimeSnapshot((snapshot.target as Record<string, unknown>) ?? {});
    }
    if (!this.bundles) throw new Error('Pinned harness bundle is unavailable');
    const bytes = await this.bundles.read(bundle, publisherId);
    const files = await unpackHarnessBundle(bytes);
    return resolveRuntimeFromHarnessBundle(files, manifest.target);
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

  private async appendEvent(runId: string, type: string, payload: Record<string, unknown>, knownSecrets: string[]): Promise<void> {
    const sanitized = redactCloudValue(payload, knownSecrets);
    const body = JSON.stringify(sanitized);
    const maxBytes = Number(process.env.CLOUD_RUN_EVENT_MAX_BYTES ?? 16_384);
    const maxEvents = Number(process.env.CLOUD_RUN_EVENT_LIMIT ?? 10_000);
    if (Buffer.byteLength(body) > maxBytes) throw new Error('Cloud run event exceeds log size limit');
    await this.database.transaction(async (manager) => {
      await manager.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [runId]);
      const inserted = await manager.query(
        `INSERT INTO cloud_run_event (id, "runId", sequence, type, payload, "occurredAt")
         SELECT gen_random_uuid(), $1, COALESCE(MAX(sequence), 0) + 1, $2, $3, now()
           FROM cloud_run_event WHERE "runId" = $1
         HAVING COUNT(*) < $4 RETURNING id`,
        [runId, type, body, maxEvents],
      );
      const count = Array.isArray(inserted) ? (Array.isArray(inserted[0]) ? inserted[0].length : inserted.length) : 0;
      if (!count) throw new Error('Cloud run event limit exceeded');
    });
  }
}
