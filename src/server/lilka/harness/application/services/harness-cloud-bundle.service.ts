import { Injectable } from '@nestjs/common';
import { PortableHistoryBundleService } from '@/server/lilka/harness/history/portable-history-bundle.service';
import { packHarnessDirectory, packPortableRuntimeDirectory } from '@/server/shared/cloud/cloud-lilka-bundle';
import { portableRootIsReady } from '@/server/lilka/harness/portable/portable-v0.helpers';
import { HarnessLocationResolver } from './harness-location-resolver.service';

@Injectable()
export class HarnessCloudBundleService {
  constructor(
    private readonly locations: HarnessLocationResolver,
    private readonly history: PortableHistoryBundleService,
  ) {}

  async packProjectHarness(projectId: string): Promise<Buffer> {
    const portable = await this.locations.resolvePortable(projectId).catch(() => null);
    if (portable && portableRootIsReady(portable.migrationState)) return packPortableRuntimeDirectory(portable.root);
    const { harnessRoot } = await this.locations.resolve(projectId);
    return packHarnessDirectory(harnessRoot);
  }

  /** Integrity metadata for journal objects uploaded outside the bounded runtime archive. */
  async projectHistoryInventory(projectId: string) {
    const portable = await this.locations.resolvePortable(projectId);
    if (!portableRootIsReady(portable.migrationState)) return [];
    return this.history.inventory(portable.root);
  }

  async streamProjectHistoryFile(projectId: string, relativePath: string) {
    const portable = await this.locations.resolvePortable(projectId);
    if (!portableRootIsReady(portable.migrationState)) throw new Error('Project has not initialized portable history in `.agents`');
    const entry = (await this.history.inventory(portable.root)).find((candidate) => candidate.path === relativePath);
    if (!entry) throw new Error(`Portable history file is not present in the integrity inventory: ${relativePath}`);
    return { entry, stream: this.history.stream(portable.root, relativePath) };
  }
}
