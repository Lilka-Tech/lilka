import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { harnessFilesystemIo } from '@/server/lilka/harness/domain/services/harness-native-filesystem';

@Injectable()
export class HistoryCaptureCredentialService implements OnApplicationBootstrap, OnModuleDestroy {
  readonly token = process.env.LILKA_HISTORY_BRIDGE_TOKEN || randomBytes(32).toString('hex');
  private readonly root = join(process.env.LILKA_DATA_DIR || join(homedir(), '.lilka'), 'computer-history', '.runtime');
  async onApplicationBootstrap(): Promise<void> {
    await harnessFilesystemIo(this.root, '.', 'ensurePrivateRoot');
    await harnessFilesystemIo(
      this.root,
      'bridge.json',
      'write',
      JSON.stringify({ token: this.token, pid: process.pid, port: Number(process.env.PORT || 3000) }),
    );
  }
  async onModuleDestroy(): Promise<void> {
    try {
      const current = JSON.parse(await harnessFilesystemIo<string>(this.root, 'bridge.json', 'read')) as { token: string };
      if (current.token === this.token) await harnessFilesystemIo(this.root, 'bridge.json', 'remove');
    } catch {
      /* A concurrent owner or already-removed file does not authorize cleanup. */
    }
  }
}
