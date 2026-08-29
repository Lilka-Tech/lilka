import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { CloudCanaryClient } from '../../../test/utils/cloud-canary-client';

async function main(): Promise<void> {
  const baseUrl = process.env.LILKA_CLOUD_URL ?? '';
  const apiKey = process.env.LILKA_CANARY_API_KEY ?? '';
  const deploymentId = process.env.LILKA_CANARY_DEPLOYMENT_ID ?? '';
  if (!baseUrl || !apiKey || !deploymentId) throw new Error('LILKA_CLOUD_URL, LILKA_CANARY_API_KEY and LILKA_CANARY_DEPLOYMENT_ID are required');
  const client = new CloudCanaryClient({ baseUrl, apiKey });
  const correlation = crypto.randomUUID();
  const startedAt = new Date();
  const run = await client.createRun({ deploymentId, payload: { synthetic: true, correlation } }, `canary:${correlation}`);
  const terminal = await client.waitForRun(run.id, {
    intervalMs: Number(process.env.LILKA_CANARY_POLL_MS ?? 1000),
    timeoutMs: Number(process.env.LILKA_CANARY_TIMEOUT_MS ?? 120_000),
  });
  const finishedAt = new Date();
  const evidenceDir = resolve(process.env.LILKA_CANARY_EVIDENCE_DIR ?? 'artifacts/canary');
  await mkdir(evidenceDir, { recursive: true });
  const evidencePath = resolve(evidenceDir, `${startedAt.toISOString().replace(/[:.]/g, '-')}.json`);
  await writeFile(
    evidencePath,
    JSON.stringify(
      {
        kind: 'cloud-canary',
        ok: terminal.status === 'succeeded',
        runId: run.id,
        correlation,
        status: terminal.status,
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        durationMs: finishedAt.getTime() - startedAt.getTime(),
      },
      null,
      2,
    ),
  );
  if (terminal.status !== 'succeeded') throw new Error(`Canary failed with terminal status ${terminal.status}`);
  process.stdout.write(`${JSON.stringify({ ok: true, runId: run.id, correlation, evidencePath })}\n`);
}

void main();
