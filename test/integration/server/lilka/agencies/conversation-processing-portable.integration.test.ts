import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import { mapConversationProcessingReferences } from '@/server/shared/portable/conversation-processing.schema';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';
import { ConversationProcessingPolicySchema, conversationProcessingSeedPolicy } from '@/server/shared/types/conversation-processing';

it('COMP-08/15 preserves customized process policy through snapshot, portable file and restored references', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-process-portable-'));
  const decider = randomUUID();
  const writer = randomUUID();
  const policy = conversationProcessingSeedPolicy(decider);
  policy.draftingAgentId = writer;
  policy.instructions = 'Customized independent process policy';
  policy.evaluations[0]!.minProbability = 0.82;
  policy.routes[1]!.policy = 'automatic';
  const references = new Map([
    [decider, 'agent:decider'],
    [writer, 'agent:writer'],
  ]);
  const portable = await mapConversationProcessingReferences(policy, async (_kind, id) => references.get(id) ?? null);
  const snapshot = ProjectSnapshotSchema.parse({
    ...EMPTY_PROJECT_SNAPSHOT,
    harness: {
      ...EMPTY_PROJECT_SNAPSHOT.harness,
      agencies: [
        {
          ref: 'agency:process',
          name: 'Conversation Processing',
          description: 'Customized',
          entryStepRef: null,
          conversationProcessing: portable,
          steps: [],
          versions: [],
        },
      ],
    },
  });
  try {
    const filesystem = new PortableFilesystem();
    await new PortableConfigurationProjectionService(new PortableConfigurationStore(filesystem)).project(root, snapshot);
    const imports = await new PortableConfigurationImportService(filesystem).inspect(root, new Set(references.values()));
    const agency = imports.find((item) => item.kind === 'agency');
    expect(agency?.unresolvedReferences).toEqual([]);
    expect((agency!.document as any).config.conversationProcessing).toEqual(portable);
    const restored = await mapConversationProcessingReferences(
      (agency!.document as any).config.conversationProcessing,
      async (_kind, ref) => [...references].find(([, value]) => value === ref)?.[0] ?? null,
    );
    expect(ConversationProcessingPolicySchema.parse(restored)).toEqual(policy);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
