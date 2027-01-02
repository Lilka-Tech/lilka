import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { DOTAGENTS_LAYOUT, DotAgentsSdkSyncService } from '@/server/shared/dotagents';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';
import { DotAgentsHookLoaderService } from '../../application/services/dotagents-hook-loader.service';
import { LILKA_HOOKS_PACK_SLUG } from '../packs/lilka-hooks';

const LEGACY_DEFAULT_SAFETY_SLUG = 'default-safety';
const LEGACY_DEFAULT_SAFETY_FILES = new Set(['index.ts', 'guard_destructive_shell.ts', 'tool_error_advisor.ts']);

@Injectable()
export class DotAgentsHooksSeed {
  constructor(
    private readonly hookLoader: DotAgentsHookLoaderService,
    @Optional() private readonly sdkSync?: DotAgentsSdkSyncService,
  ) {}

  async runBootstrap(): Promise<void> {
    await this.sdkSync?.syncUserSdk();
    await this.ensureLilkaHooksPack();
    await this.retireLegacyDefaultSafetyPack();
  }

  private async ensureLilkaHooksPack(): Promise<void> {
    await this.hookLoader.syncOfficialHookPack({
      packSlug: LILKA_HOOKS_PACK_SLUG,
      scope: 'user',
      projectId: null,
    });
  }

  private async retireLegacyDefaultSafetyPack(): Promise<void> {
    const legacyDir = join(resolveDotAgentsUserRoot(), DOTAGENTS_LAYOUT.hooksDir, LEGACY_DEFAULT_SAFETY_SLUG);
    const entries = await readdir(legacyDir).catch(() => null);
    if (!entries) return;
    const onlyLegacyStarterFiles = entries.every((entry) => LEGACY_DEFAULT_SAFETY_FILES.has(entry));
    if (!onlyLegacyStarterFiles) return;
    await rm(legacyDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
