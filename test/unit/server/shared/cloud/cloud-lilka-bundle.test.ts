import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  assertValidHarnessBundle,
  packHarnessDirectory,
  packHarnessDirectoryFromFileList,
  resolveRuntimeFromHarnessBundle,
  unpackHarnessBundle,
} from '@/server/shared/cloud/cloud-lilka-bundle';

const cleanup: string[] = [];
afterEach(async () => {
  for (const directory of cleanup.splice(0)) await rm(directory, { recursive: true, force: true });
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'lilka-cloud-bundle-'));
  cleanup.push(root);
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
description: triage agent
systemPrompt: Analyze the alert carefully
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
    description: Triage the alert
    stepKind: standard
    agentRef: agent:triage
    allowedNextStepRefs:
      - step:report
    maxRetries: 1
  - ref: step:report
    name: Report
    description: Report the outcome
    stepKind: final
    allowedNextStepRefs: []
    maxRetries: 0
`,
  );
  return root;
}

describe('cloud lilka bundle', () => {
  it('packs and unpacks a portable harness archive and resolves agency runtime', async () => {
    const root = await fixture();
    const archive = await packHarnessDirectory(root);
    const files = await unpackHarnessBundle(archive);
    assertValidHarnessBundle(files);
    const runtime = resolveRuntimeFromHarnessBundle(files, { kind: 'agency', id: 'agency:incident' });
    expect(runtime).toMatchObject({
      kind: 'agency',
      systemPrompt: 'incident agency',
      entryStepId: 'step:triage',
    });
    expect(runtime.steps.map((step) => step.id)).toEqual(['step:report', 'step:triage']);
    expect(runtime.steps.find((step) => step.id === 'step:triage')?.prompt).toBe('Triage the alert');
  });

  it('rejects invalid bundle archives fail-closed', async () => {
    await expect(unpackHarnessBundle(new Uint8Array())).rejects.toThrow();
    const files = new Map([['manifest.yaml', Buffer.from('schemaVersion: 2\nproject: { id: qa, name: QA }\nresources: {}\n')]]);
    expect(() => assertValidHarnessBundle(files)).not.toThrow();
    expect(() => resolveRuntimeFromHarnessBundle(files, { kind: 'agency', id: 'agency:missing' })).toThrow('does not contain agency target');
  });

  it('packs explicit file lists for desktop publishing helpers', async () => {
    const root = await fixture();
    const archive = await packHarnessDirectoryFromFileList(root, [
      'manifest.yaml',
      'resources/agencies/incident.yaml',
      'resources/agents/triage.yaml',
    ]);
    const runtime = resolveRuntimeFromHarnessBundle(await unpackHarnessBundle(archive), { kind: 'agency', id: 'agency:incident' });
    expect(runtime.entryStepId).toBe('step:triage');
  });
});
