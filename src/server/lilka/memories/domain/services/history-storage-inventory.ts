import { z } from 'zod';
import { harnessFilesystemIo } from '@/server/lilka/harness/domain/services/harness-native-filesystem';

const inventorySchema = z
  .object({ bytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), files: z.number().int().nonnegative().max(1_000_000) })
  .strict();

/** Physical observed sizes, not an atomic quota reservation. Includes unindexed
 * files and desktop queues, never reads evidence bodies or follows symlinks.
 * Unsupported entries and failed metadata reads invalidate the measurement.
 * Concurrent additions/removals can still occur: this is not a snapshot. */
export async function historyStorageInventory(root: string, authorize: () => Promise<void>) {
  await authorize();
  const result = await harnessFilesystemIo<unknown>(root, '', 'privateHistoryUsage');
  await authorize();
  return { ...inventorySchema.parse(result), observedAt: new Date().toISOString() };
}
