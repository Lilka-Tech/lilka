import { Injectable } from '@nestjs/common';
import { packHarnessDirectory } from '@/server/shared/cloud/cloud-lilka-bundle';
import { HarnessLocationResolver } from './harness-location-resolver.service';

@Injectable()
export class HarnessCloudBundleService {
  constructor(private readonly locations: HarnessLocationResolver) {}

  async packProjectHarness(projectId: string): Promise<Buffer> {
    const { harnessRoot } = await this.locations.resolve(projectId);
    return packHarnessDirectory(harnessRoot);
  }
}
