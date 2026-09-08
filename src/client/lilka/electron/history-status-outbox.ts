import { dirname, join } from 'node:path';
import { z } from 'zod';
import { type HarnessDirectoryEntry, harnessFilesystemIo } from '@/server/lilka/harness/domain/services/harness-native-filesystem';
import { type HistoryCaptureStatus, HistoryCaptureStatusSchema } from '@/server/shared/schemas/history-capture-status.schema';

const envelopeSchema = z.object({ event: HistoryCaptureStatusSchema, stagedAt: z.number().int().nonnegative() }).strict();
const filename = /^[a-f0-9-]{36}\.status\.json$/;

/** Private diagnostic queue; never mixed with captured evidence or project data.
 * The caller serializes operations and supplies freshly authorized delivery. */
export class HistoryStatusOutbox {
  constructor(private readonly directory: string) {}
  private root(principalId: string) {
    z.string().uuid().parse(principalId);
    return join(this.directory, 'computer-history', principalId, 'desktop-status-pending');
  }
  private async entries(root: string) {
    await harnessFilesystemIo(root, '.', 'ensurePrivateRoot');
    const entries = await harnessFilesystemIo<HarnessDirectoryEntry[]>(root, '', 'list');
    if (entries.some((item) => !item.file || item.symbolic || !filename.test(item.name))) throw new Error('Invalid status outbox entry');
    if (entries.length > 1000) throw new Error('Status outbox capacity exceeded');
    return entries;
  }
  private async read(root: string, name: string) {
    const envelope = envelopeSchema.parse(JSON.parse(await harnessFilesystemIo<string>(root, name, 'readBounded', '1024')));
    if (`${envelope.event.id}.status.json` !== name) throw new Error('Status outbox identity conflict');
    return envelope;
  }
  async stage(principalId: string, value: HistoryCaptureStatus, now = Date.now(), maxBytes = 5 * 1024 ** 3) {
    z.number()
      .int()
      .min(0)
      .max(100 * 1024 ** 3)
      .parse(maxBytes);
    const event = HistoryCaptureStatusSchema.parse(value);
    let envelope = envelopeSchema.parse({ event, stagedAt: now });
    const root = this.root(principalId),
      name = `${event.id}.status.json`,
      entries = await this.entries(root);
    if (entries.some((item) => item.name === name)) {
      const existing = await this.read(root, name);
      if (JSON.stringify(existing.event) !== JSON.stringify(event)) throw new Error('Status outbox identity conflict');
      // Preserve the original retention clock while reconciling durability through
      // the native lock/sync path, even when a previous call published the bytes.
      envelope = existing;
    } else if (entries.length >= 1000) throw new Error('Status outbox capacity exceeded');
    await harnessFilesystemIo(dirname(root), '.', 'ensurePrivateRoot');
    await harnessFilesystemIo(
      dirname(root),
      `desktop-status-pending/${name}`,
      'privateHistoryWrite',
      JSON.stringify({ body: JSON.stringify(envelope), maxBytes }),
      true,
    );
  }
  async drain(principalId: string, deviceId: string, policyVersion: number, deliver: (event: HistoryCaptureStatus) => Promise<{ id: string } | null>) {
    const root = this.root(principalId);
    let delivered = 0;
    for (const entry of await this.entries(root)) {
      const { event } = await this.read(root, entry.name);
      if (event.deviceId !== deviceId || event.policyVersion !== policyVersion) continue;
      const receipt = await deliver(event);
      if (!receipt || receipt.id !== event.id) return;
      await harnessFilesystemIo(dirname(root), `desktop-status-pending/${entry.name}`, 'privateHistoryRemove');
      if (++delivered >= 20) return;
    }
  }
  async expire(principalId: string, days: number, now = Date.now()) {
    z.number().int().min(1).max(365).parse(days);
    const root = this.root(principalId);
    for (const entry of await this.entries(root)) {
      const { stagedAt } = await this.read(root, entry.name);
      if (now - stagedAt >= days * 86_400_000) await harnessFilesystemIo(dirname(root), `desktop-status-pending/${entry.name}`, 'privateHistoryRemove');
    }
  }
}
