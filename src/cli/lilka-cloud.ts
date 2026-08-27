#!/usr/bin/env bun
import { LilkaCloudClient } from '../sdk/lilka-cloud-client';

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const baseUrl = process.env.LILKA_CLOUD_URL ?? 'http://localhost:3001';
  const apiKey = process.env.LILKA_API_KEY;
  if (!apiKey) throw new Error('LILKA_API_KEY is required');
  const client = new LilkaCloudClient({ baseUrl, apiKey });
  const value = (flag: string) => { const index = args.indexOf(flag); return index >= 0 ? args[index + 1] : undefined; };
  let result: unknown;
  if (command === 'run:create') {
  const deploymentId = value('--deployment'); const input = value('--input') ?? '{}'; const idempotencyKey = value('--idempotency-key') ?? crypto.randomUUID();
  if (!deploymentId) throw new Error('--deployment is required');
  result = await client.createRun({ deploymentId, payload: JSON.parse(input) }, idempotencyKey);
  } else if (command === 'run:get') {
  const id = args[0]; if (!id) throw new Error('run id is required'); result = await client.getRun(id);
  } else if (command === 'run:cancel') {
  const id = args[0]; if (!id) throw new Error('run id is required'); result = await client.cancelRun(id);
  } else if (command === 'run:wait') {
  const id = args[0]; if (!id) throw new Error('run id is required'); result = await client.waitForRun(id);
  } else {
  throw new Error('Usage: lilka-cloud run:create --deployment ID [--input JSON] [--idempotency-key KEY] | run:get ID | run:cancel ID | run:wait ID');
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}
void main().catch(error => { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
