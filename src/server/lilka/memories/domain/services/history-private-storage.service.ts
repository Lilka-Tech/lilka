import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { harnessFilesystemIo } from '@/server/lilka/harness/domain/services/harness-native-filesystem';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { historyStorageInventory } from './history-storage-inventory';

export class HistoryArtifactMissingError extends Error {
  constructor() {
    super('Private history artifact is unavailable or invalid');
  }
}

export class HistoryStorageCapacityError extends Error {
  constructor() {
    super('Private history storage budget exceeded');
  }
}

export class HistoryStorageBusyError extends Error {
  constructor() {
    super('Private history storage is busy');
  }
}

@Injectable()
export class HistoryPrivateStorageService {
  private readonly writes = new Map<string, Promise<void>>();
  async inventory(principalId: string, authorize: () => Promise<void>) {
    return historyStorageInventory(this.root(principalId), authorize);
  }
  private root(principalId: string): string {
    z.string().uuid().parse(principalId);
    return join(resolveLilkaDataDirectory(), 'computer-history', principalId);
  }

  private validatePath(path: string): string {
    if (!/^[a-f0-9-]{36}\.(events|image)\.json$/.test(path)) throw new Error('Invalid private history artifact');
    return path;
  }

  async write(
    principalId: string,
    path: string,
    content: unknown,
    maxBytes = 5 * 1024 ** 3,
    reclaim?: (requiredBytes: number) => Promise<void>,
  ): Promise<void> {
    const root = this.root(principalId);
    const relative = this.validatePath(path);
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new Error('Invalid private history budget');
    const serialized = JSON.stringify(content);
    if (typeof serialized !== 'string') throw new Error('Invalid private history content');
    const size = Buffer.byteLength(serialized);
    const pending = (this.writes.get(principalId) ?? Promise.resolve())
      .catch(() => undefined)
      .then(async () => {
        await harnessFilesystemIo(root, '.', 'ensurePrivateRoot');
        const publish = () => harnessFilesystemIo(root, relative, 'privateHistoryWrite', JSON.stringify({ body: serialized, maxBytes }), true);
        try {
          // Native admission recognizes identical retries under the owner lock,
          // even after a budget reduction. Never reclaim sources for a no-op.
          try {
            await publish();
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'HISTORY_STORAGE_CAPACITY' || !reclaim || size > maxBytes) throw error;
            const usage = await this.inventory(principalId, async () => {});
            const deficit = Math.max(0, usage.bytes - (maxBytes - size));
            if (deficit > 0) await reclaim(deficit);
            // Maintenance is not proof of capacity. Remeasure and publish together
            // under the native lock, including additions from desktop processes.
            await publish();
          }
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'HISTORY_STORAGE_CAPACITY') throw new HistoryStorageCapacityError();
          if ((error as NodeJS.ErrnoException).code === 'HISTORY_STORAGE_BUSY') throw new HistoryStorageBusyError();
          throw error;
        }
      });
    this.writes.set(principalId, pending);
    try {
      await pending;
    } finally {
      if (this.writes.get(principalId) === pending) this.writes.delete(principalId);
    }
  }

  async read<T>(principalId: string, path: string): Promise<T> {
    const root = this.root(principalId),
      relative = this.validatePath(path);
    try {
      return JSON.parse(await harnessFilesystemIo<string>(root, relative, 'readBounded', String(9 * 1024 * 1024))) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new HistoryArtifactMissingError();
      throw new Error('Private history artifact is unavailable or invalid');
    }
  }

  async remove(principalId: string, path: string): Promise<void> {
    try {
      await harnessFilesystemIo(this.root(principalId), this.validatePath(path), 'privateHistoryRemove');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'HISTORY_STORAGE_BUSY') throw new HistoryStorageBusyError();
      throw error;
    }
  }
}
