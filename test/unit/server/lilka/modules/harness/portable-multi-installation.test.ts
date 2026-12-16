import { expect, it } from 'bun:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

it('treats .agents as the sole source of truth across direct disk edits and deletions without manifests or lockfiles', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-file-first-'));
  try {
    const fs = new PortableFilesystem();
    const store = new PortableConfigurationStore(fs);
    const importer = new PortableConfigurationImportService(fs);
    const projection = new PortableConfigurationProjectionService(store, fs, importer);

    const snapshot = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        agents: [
          {
            ref: 'agent:shared',
            name: 'Shared',
            description: 'Shared agent',
            type: 'internal',
            systemPrompt: 'preserve me',
            toolUseMode: 'progressive',
            skillUseMode: 'progressive',
            mcpUseMode: 'progressive',
            toolExecutionMode: 'sync',
            modelRef: null,
            executionSequence: [],
            toolPermissionRefs: [],
            mcpRefs: [],
            skillRefs: [],
          },
        ],
      },
    });
    await projection.project(root, snapshot);
    const agentPath = join(root, 'agents/shared/agent.md');
    expect(await readFile(agentPath, 'utf8')).toContain('preserve me');

    // External direct edit on disk always wins when hydrating any installation.
    await writeFile(agentPath, `---\nid: shared\nname: Shared\ndescription: Edited on disk\n---\n\nEdited prompt on disk.\n`);
    const hydrated = await importer.buildSnapshotFromDisk(root, snapshot);
    expect(hydrated.snapshot.harness.agents[0]?.systemPrompt).toBe('Edited prompt on disk.');
    expect(hydrated.snapshot.harness.agents[0]?.description).toBe('Edited on disk');
    expect(hydrated.removedResources).toEqual([]);

    // Removing the file from .agents removes it from the hydrated snapshot.
    await rm(agentPath);
    const afterDelete = await importer.buildSnapshotFromDisk(root, hydrated.snapshot);
    expect(afterDelete.snapshot.harness.agents).toHaveLength(0);
    expect(afterDelete.removedResources).toEqual([{ kind: 'agent', ref: 'agent:shared' }]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
