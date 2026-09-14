import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { type HarnessDirectoryEntry, harnessFilesystemIo } from '@/server/lilka/harness/domain/services/harness-native-filesystem';
import { type CapturedHistory, CapturedHistorySchema } from '@/server/shared/schemas/history-capture.schema';
import { HistoryStatusOutbox } from './history-status-outbox';

const receiptSchema = z
  .object({
    principalId: z.string().uuid(),
    deviceId: z.string().uuid(),
    policyVersion: z.number().int().positive(),
    sessionId: z.string().uuid(),
    sequence: z.number().int().nonnegative(),
    textHash: z.string().length(64),
    imageHash: z.string().length(64).nullable(),
  })
  .strict();
const hash = (body: string) => createHash('sha256').update(body).digest('hex');
const receiptName = /^([a-f0-9-]{36}-\d+)\.receipt\.json$/;
const ackName = /^([a-f0-9-]{36}-\d+)\.acked\.json$/;
// Shared by spool instances in this process, not an interprocess quota lock.
const staging = new Map<string, Promise<void>>();
const stagingUsage = new Map<string, { bytes: number; count: number }>();
const eventName = /^([a-f0-9-]{36}-\d+)\.events\.json$/;
const retentionSchema = z
  .object({ principalId: z.string().uuid(), screenshotDays: z.number().int().min(1).max(365), textDays: z.number().int().min(1).max(365) })
  .strict()
  .refine((value) => value.screenshotDays <= value.textDays);

/** Local capture outbox, separate from project trees and server-published evidence.
 * Receipt publication is last; acknowledgment is durable before unlinking data. */
export class HistoryDesktopSpool {
  constructor(
    private readonly dataDirectory: string,
    private readonly maxBytes = 16 * 1024 * 1024,
  ) {}
  /** Deletion policy only: never contains capture consent, transport credentials or models. */
  async saveRetentionPolicy(principalId: string, policy: { screenshotDays: number; textDays: number }): Promise<void> {
    const value = retentionSchema.parse({ principalId, screenshotDays: policy.screenshotDays, textDays: policy.textDays });
    const root = join(this.dataDirectory, 'computer-history', value.principalId);
    await harnessFilesystemIo(root, '.', 'ensurePrivateRoot');
    await harnessFilesystemIo(root, 'desktop-retention.json', 'write', JSON.stringify(value));
  }
  async expireOffline(now = Date.now()): Promise<number> {
    const root = join(this.dataDirectory, 'computer-history');
    await harnessFilesystemIo(root, '.', 'ensurePrivateRoot');
    const owners = await harnessFilesystemIo<HarnessDirectoryEntry[]>(root, '', 'list');
    let removed = 0;
    let failed = false;
    for (const owner of owners) {
      if (!z.string().uuid().safeParse(owner.name).success) continue;
      if (owner.symbolic || !owner.directory) {
        failed = true;
        continue;
      }
      const path = `${owner.name}/desktop-retention.json`;
      try {
        const stat = await harnessFilesystemIo<{ bytes: number; file: boolean; symbolic: boolean }>(root, path, 'stat');
        if (!stat.file || stat.symbolic || !Number.isSafeInteger(stat.bytes) || stat.bytes > 1024) throw new Error('Invalid retention policy file');
        const policy = retentionSchema.parse(JSON.parse(await harnessFilesystemIo<string>(root, path, 'readBounded', '1024')));
        if (policy.principalId !== owner.name) throw new Error('Retention policy owner conflict');
        removed += await this.expire(owner.name, policy, now);
        await new HistoryStatusOutbox(this.dataDirectory).expire(owner.name, policy.textDays, now);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') failed = true;
      }
    }
    if (failed) throw new Error('Offline history retention remains partially pending');
    return removed;
  }
  private root(principalId: string): string {
    z.string().uuid().parse(principalId);
    return join(this.dataDirectory, 'computer-history', principalId, 'desktop-pending');
  }
  private key(event: Pick<CapturedHistory, 'sessionId' | 'sequence'>): string {
    z.string().uuid().parse(event.sessionId);
    z.number().int().nonnegative().parse(event.sequence);
    return `${event.sessionId}-${event.sequence}`;
  }
  private async entries(root: string): Promise<HarnessDirectoryEntry[]> {
    await harnessFilesystemIo(root, '.', 'ensurePrivateRoot');
    return harnessFilesystemIo(root, '', 'list');
  }
  private async immutable(root: string, path: string, body: string, ownerBudget?: number): Promise<void> {
    try {
      const existing = await this.readArtifact(root, path);
      if (existing !== body) throw new Error('Pending capture identity conflict');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      if (ownerBudget === undefined) await harnessFilesystemIo(root, path, 'write', body, true);
    }
    // Existing bytes do not prove a previous publication reached durable storage.
    // Identical retries must reacquire the owner lock and synchronize directories
    // through the native publication path, including after an unknown result.
    if (ownerBudget !== undefined)
      await harnessFilesystemIo(dirname(root), `desktop-pending/${path}`, 'privateHistoryWrite', JSON.stringify({ body, maxBytes: ownerBudget }), true);
  }
  private readArtifact(root: string, path: string): Promise<string> {
    // Enforce limits on the opened handle, including growth after directory/stat checks.
    const limit = path.endsWith('.image.json') ? 9 * 1024 * 1024 : path.endsWith('.events.json') ? 1024 * 1024 : 1024;
    return harnessFilesystemIo<string>(root, path, 'readBounded', String(limit));
  }
  private async cleanupAcknowledged(root: string, key: string): Promise<void> {
    for (const suffix of ['events', 'image', 'image-expired', 'receipt', 'acked']) await this.removeArtifact(root, `${key}.${suffix}.json`);
  }
  private removeArtifact(root: string, name: string): Promise<void> {
    return harnessFilesystemIo(dirname(root), `desktop-pending/${name}`, 'privateHistoryRemove');
  }
  async expiredImageHash(principalId: string, event: Pick<CapturedHistory, 'sessionId' | 'sequence'>): Promise<string | null> {
    try {
      return z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .parse(JSON.parse(await this.readArtifact(this.root(principalId), `${this.key(event)}.image-expired.json`)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }
  /** Retention applies to revoked generations too; it never authorizes delivery. */
  async expire(principalId: string, policy: { screenshotDays: number; textDays: number }, now = Date.now()): Promise<number> {
    z.number().int().min(1).max(365).parse(policy.screenshotDays);
    z.number().int().min(policy.screenshotDays).max(365).parse(policy.textDays);
    const root = this.root(principalId);
    const entries = await this.entries(root);
    let removed = 0;
    if (entries.some((entry) => entry.symbolic || !entry.file)) throw new Error('Invalid capture spool entry');
    let bytes = 0;
    for (const entry of entries) {
      const stat = await harnessFilesystemIo<{ bytes: number }>(root, entry.name, 'stat');
      if (!Number.isSafeInteger(stat.bytes) || stat.bytes < 0) throw new Error('Capture spool size protection is unavailable');
      bytes += stat.bytes;
      // Lowering admission capacity must not strand previously admitted private
      // data. Retention retains the original bounded default processing budget.
      if (bytes > Math.max(this.maxBytes, 16 * 1024 * 1024)) throw new Error('Capture spool exceeds retention read budget');
    }
    const acked = new Set<string>();
    for (const entry of entries) {
      const match = ackName.exec(entry.name);
      if (!match) continue;
      if ((await this.readArtifact(root, entry.name)) !== '{}') throw new Error('Invalid pending acknowledgment');
      const ackId = match[1];
      if (!ackId) continue;
      acked.add(ackId);
      await this.cleanupAcknowledged(root, ackId);
      removed++;
    }
    for (const entry of entries) {
      const match = receiptName.exec(entry.name);
      if (!match || acked.has(match[1]!)) continue;
      const key = match[1]!;
      const receipt = receiptSchema.parse(JSON.parse(await this.readArtifact(root, entry.name)));
      if (receipt.principalId !== principalId || this.key(receipt) !== key) throw new Error('Pending receipt scope conflict');
      const body = await this.readArtifact(root, `${key}.events.json`);
      if (hash(body) !== receipt.textHash) throw new Error('Pending capture integrity check failed');
      const event = CapturedHistorySchema.parse(JSON.parse(body));
      if (event.deviceId !== receipt.deviceId || event.policyVersion !== receipt.policyVersion || this.key(event) !== key)
        throw new Error('Pending capture authority conflict');
      const age = now - Date.parse(event.observedAt);
      if (age >= policy.textDays * 86_400_000) {
        await this.acknowledge(principalId, event);
        removed++;
        continue;
      }
      if (receipt.imageHash && (age >= policy.screenshotDays * 86_400_000 || (await this.expiredImageHash(principalId, event)))) {
        if (!(await this.expiredImageHash(principalId, event))) {
          const image = await this.readArtifact(root, `${key}.image.json`);
          if (hash(image) !== receipt.imageHash) throw new Error('Pending capture integrity check failed');
          const original = CapturedHistorySchema.parse({ ...event, screenshot: JSON.parse(image) });
          await this.immutable(root, `${key}.image-expired.json`, JSON.stringify(hash(JSON.stringify(original))));
        }
        // Marker is durable before unlink, so a crash never resurrects an image.
        await this.removeArtifact(root, `${key}.image.json`);
        removed++;
      }
    }
    // stage() writes text first and the receipt last. Interrupted publications
    // are not eligible for delivery, but still contain private retained data.
    const published = new Set(entries.filter((entry) => receiptName.test(entry.name)).map((entry) => entry.name.replace('.receipt.json', '')));
    for (const entry of entries) {
      const match = eventName.exec(entry.name);
      if (!match || published.has(match[1]!) || acked.has(match[1]!)) continue;
      const key = match[1]!;
      const event = CapturedHistorySchema.parse(JSON.parse(await this.readArtifact(root, entry.name)));
      if (this.key(event) !== key || event.screenshot) throw new Error('Invalid unpublished capture');
      const age = now - Date.parse(event.observedAt);
      if (age >= policy.textDays * 86_400_000) {
        await this.acknowledge(principalId, event);
        removed++;
      } else if (age >= policy.screenshotDays * 86_400_000 && entries.some((candidate) => candidate.name === `${key}.image.json`)) {
        await this.removeArtifact(root, `${key}.image.json`);
        removed++;
      }
    }
    return removed;
  }
  async stage(principalId: string, raw: CapturedHistory, ownerBudget = 5 * 1024 ** 3): Promise<void> {
    z.number()
      .int()
      .min(0)
      .max(100 * 1024 ** 3)
      .parse(ownerBudget);
    const event = CapturedHistorySchema.parse(raw),
      root = this.root(principalId);
    const bytes = Buffer.byteLength(JSON.stringify(event));
    const usage = stagingUsage.get(root) ?? { bytes: 0, count: 0 };
    // Serialized payload budget, not an exact JavaScript heap measurement.
    if (usage.count >= 128 || bytes > Math.min(this.maxBytes, 16 * 1024 * 1024) - usage.bytes) {
      throw new Error('Capture spool staging storage budget exceeded');
    }
    usage.bytes += bytes;
    usage.count++;
    stagingUsage.set(root, usage);
    const pending = (staging.get(root) ?? Promise.resolve()).catch(() => undefined).then(() => this.stageSerial(principalId, event, ownerBudget));
    staging.set(root, pending);
    try {
      await pending;
    } finally {
      usage.bytes -= bytes;
      usage.count--;
      if (!usage.count) stagingUsage.delete(root);
      if (staging.get(root) === pending) staging.delete(root);
    }
  }
  private async stageSerial(principalId: string, event: CapturedHistory, ownerBudget: number): Promise<void> {
    const root = this.root(principalId),
      key = this.key(event);
    await harnessFilesystemIo(dirname(root), '.', 'ensurePrivateRoot');
    const entries = await this.entries(root);
    if (entries.some((entry) => entry.symbolic || !entry.file)) throw new Error('Unexpected entry in private capture spool');
    if (entries.some((entry) => entry.name === `${key}.acked.json` || entry.name === `${key}.image-expired.json`))
      throw new Error('Pending capture has expired or been acknowledged');
    const { screenshot, ...text } = event;
    const body = JSON.stringify(text);
    const image = screenshot ? JSON.stringify(screenshot) : null;
    const receipt = JSON.stringify({
      principalId,
      deviceId: event.deviceId,
      policyVersion: event.policyVersion,
      sessionId: event.sessionId,
      sequence: event.sequence,
      textHash: hash(body),
      imageHash: image ? hash(image) : null,
    });
    const artifacts = [[`${key}.events.json`, body], ...(image ? [[`${key}.image.json`, image]] : []), [`${key}.receipt.json`, receipt]] as Array<
      [string, string]
    >;
    let used = 0;
    for (const entry of entries) {
      if (entry.symbolic || !entry.file) throw new Error('Unexpected entry in private capture spool');
      const stat = await harnessFilesystemIo<{ bytes: number }>(root, entry.name, 'stat');
      if (!Number.isSafeInteger(stat.bytes) || stat.bytes < 0) throw new Error('Capture spool size protection is unavailable');
      used += stat.bytes;
    }
    const additional = artifacts
      .filter(([name]) => !entries.some((entry) => entry.name === name))
      .reduce((sum, [, value]) => sum + Buffer.byteLength(value), 0);
    if (used + additional > this.maxBytes - 4096) throw new Error('Capture spool storage budget exceeded');
    for (const [path, content] of artifacts) await this.immutable(root, path, content, ownerBudget);
  }
  async recover(principalId: string, deviceId: string, policyVersion: number): Promise<CapturedHistory[]> {
    const root = this.root(principalId);
    const entries = await this.entries(root);
    let bytes = 0;
    for (const entry of entries) {
      if (!entry.file || entry.symbolic) throw new Error('Invalid capture spool entry');
      const stat = await harnessFilesystemIo<{ bytes: number }>(root, entry.name, 'stat');
      if (!Number.isSafeInteger(stat.bytes) || stat.bytes < 0) throw new Error('Capture spool size protection is unavailable');
      bytes += stat.bytes;
      if (bytes > this.maxBytes) throw new Error('Capture spool exceeds recovery budget');
    }
    for (const entry of entries) {
      const match = ackName.exec(entry.name);
      if (match) {
        if ((await this.readArtifact(root, entry.name)) !== '{}') throw new Error('Invalid pending acknowledgment');
        await this.cleanupAcknowledged(root, match[1]!);
      }
    }
    const acked = new Set(entries.filter((entry) => ackName.test(entry.name)).map((entry) => entry.name.replace('.acked.json', '')));
    const result: CapturedHistory[] = [];
    for (const entry of entries) {
      const match = receiptName.exec(entry.name);
      if (!match || acked.has(match[1]!)) continue;
      if (!entry.file || entry.symbolic) throw new Error('Invalid pending receipt');
      const receipt = receiptSchema.parse(JSON.parse(await this.readArtifact(root, entry.name)));
      if (receipt.principalId !== principalId || this.key(receipt) !== match[1]) throw new Error('Pending receipt scope conflict');
      // Preserve revoked generations on disk, but never reactivate them implicitly.
      if (receipt.deviceId !== deviceId || receipt.policyVersion !== policyVersion) continue;
      const body = await this.readArtifact(root, `${match[1]}.events.json`);
      const imageExpired = await this.expiredImageHash(principalId, receipt);
      const image = receipt.imageHash && !imageExpired ? await this.readArtifact(root, `${match[1]}.image.json`) : null;
      if (hash(body) !== receipt.textHash || (image && hash(image) !== receipt.imageHash)) throw new Error('Pending capture integrity check failed');
      const event = CapturedHistorySchema.parse({ ...JSON.parse(body), ...(image ? { screenshot: JSON.parse(image) } : {}) });
      if (event.deviceId !== deviceId || event.policyVersion !== policyVersion || this.key(event) !== match[1])
        throw new Error('Pending capture authority conflict');
      result.push(event);
    }
    return result.sort((a, b) => a.sessionId.localeCompare(b.sessionId) || a.sequence - b.sequence);
  }
  async acknowledge(principalId: string, event: CapturedHistory): Promise<void> {
    const root = this.root(principalId);
    const key = this.key(event);
    await this.entries(root);
    await this.immutable(root, `${key}.acked.json`, '{}');
    await this.cleanupAcknowledged(root, key);
  }
}
