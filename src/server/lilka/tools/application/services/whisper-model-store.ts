import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { type FileHandle, link, mkdir, open, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import lockfile from 'proper-lockfile';

// Fixed public checkpoint provenance: https://github.com/openai/whisper/blob/main/whisper/__init__.py
export const WHISPER_CHECKPOINTS = {
  tiny: 'https://openaipublic.azureedge.net/main/whisper/models/65147644a518d12f04e32d6f3b26facc3f8dd46e5390956a9424a650c0ce22b9/tiny.pt',
  base: 'https://openaipublic.azureedge.net/main/whisper/models/ed3a0b6b1c0edf879ad9b11b1af5a0e6ab5db9205f891f668f8b0e6c6326e34e/base.pt',
  small: 'https://openaipublic.azureedge.net/main/whisper/models/9ecf779972d90ba49c06d968637d720dd632c55bbf19d441fb42bf17a411e794/small.pt',
  medium: 'https://openaipublic.azureedge.net/main/whisper/models/345ae4da62f9b3d59415adc60127b97c714f32e89e936602e85993674d08dcb1/medium.pt',
  large: 'https://openaipublic.azureedge.net/main/whisper/models/e5b1a55b89c1367dacf97e3e19bfd829a01529dbfdeefa8caeb59b3f1b81dadb/large-v3.pt',
  'large-v2': 'https://openaipublic.azureedge.net/main/whisper/models/81f7c96c852ee8fc832187b0132e569d6c3065a3252ed18e56effd0b6a73e524/large-v2.pt',
  'large-v3': 'https://openaipublic.azureedge.net/main/whisper/models/e5b1a55b89c1367dacf97e3e19bfd829a01529dbfdeefa8caeb59b3f1b81dadb/large-v3.pt',
} as const;
export type CheckpointModel = keyof typeof WHISPER_CHECKPOINTS;
type Job = { controller: AbortController; receivedBytes: number; totalBytes: number | null; error?: string; downloading: boolean };
export class WhisperModelStore {
  private readonly jobs = new Map<string, Job>();
  private readonly verification = new Map<string, Promise<string | null>>();
  private readonly verified = new Map<string, { signature: string; valid: boolean }>();
  constructor(
    private readonly directory = join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'whisper'),
    private readonly request: typeof fetch = fetch,
    private readonly catalog: Record<string, string> = WHISPER_CHECKPOINTS,
  ) {}
  private descriptor(model: string) {
    if (!Object.hasOwn(this.catalog, model)) throw new Error('Unsupported Whisper model');
    const url = this.catalog[model];
    return { url, hash: url.split('/').at(-2)!, path: join(this.directory, basename(url)) };
  }
  async availablePath(model: string): Promise<string | null> {
    const descriptor = this.descriptor(model);
    const existing = this.verification.get(descriptor.path);
    if (existing) return existing;
    const pending = this.verifyPath(descriptor);
    this.verification.set(descriptor.path, pending);
    try {
      return await pending;
    } finally {
      if (this.verification.get(descriptor.path) === pending) this.verification.delete(descriptor.path);
    }
  }
  private async verifyPath({ path, hash }: { path: string; hash: string }): Promise<string | null> {
    let file: FileHandle | undefined;
    try {
      file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
      const info = await file.stat();
      if (!info.isFile()) return null;
      const signature = `${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`;
      if (this.verified.get(path)?.signature !== signature) {
        this.verified.set(path, { signature, valid: (await this.hashCheckpoint(file)) === hash });
      }
      return this.verified.get(path)?.valid ? path : null;
    } catch {
      return null;
    } finally {
      await file?.close().catch(() => {});
    }
  }
  private async hashCheckpoint(file: FileHandle) {
    const digest = createHash('sha256');
    for await (const chunk of file.createReadStream({ autoClose: false })) digest.update(chunk);
    return digest.digest('hex');
  }
  async list() {
    return Promise.all(
      Object.keys(this.catalog).map(async (model) => {
        const { url, hash, path } = this.descriptor(model);
        const job = this.jobs.get(path);
        return {
          model,
          available: Boolean(await this.availablePath(model)),
          source: url,
          sha256: hash,
          downloading: job?.downloading ?? false,
          receivedBytes: job?.receivedBytes ?? 0,
          totalBytes: job?.totalBytes ?? null,
          error: job?.error ?? null,
        };
      }),
    );
  }
  async requirePath(model: string) {
    const path = await this.availablePath(model);
    if (!path)
      throw new Error(
        `Whisper model '${model}' is missing or failed checksum verification. Open Settings > Transcription and explicitly download this model, or select an installed model.`,
      );
    return path;
  }
  async start(model: string) {
    const descriptor = this.descriptor(model);
    if (this.jobs.get(descriptor.path)?.downloading || (await this.availablePath(model))) return;
    // Recheck after asynchronous verification, so aliases share one writer.
    if (this.jobs.get(descriptor.path)?.downloading) return;
    const job: Job = { controller: new AbortController(), receivedBytes: 0, totalBytes: null, downloading: true };
    this.jobs.set(descriptor.path, job);
    void this.download(descriptor, job);
  }
  cancel(model: string) {
    this.jobs.get(this.descriptor(model).path)?.controller.abort();
  }
  private async publish(descriptor: { url: string; hash: string; path: string }, partial: string, signal: AbortSignal) {
    let compromised = false;
    // Short, cross-process publication lock with heartbeat/stale-lock recovery.
    const release: () => Promise<void> = await lockfile.lock(descriptor.path, {
      realpath: false,
      stale: 30000,
      update: 10000,
      retries: { retries: 20, minTimeout: 50, maxTimeout: 250 },
      onCompromised: () => {
        compromised = true;
      },
    });
    let backup: string | undefined;
    try {
      signal.throwIfAborted();
      if (await this.verifyPath(descriptor)) return; // Another writer installed valid weights.
      if (compromised) throw new Error('Checkpoint publication lock lost');
      try {
        backup = `${descriptor.path}.corrupt-${randomUUID()}.backup`;
        await rename(descriptor.path, backup);
      } catch (error) {
        backup = undefined;
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      try {
        signal.throwIfAborted();
        if (compromised) throw new Error('Checkpoint publication lock lost');
        await link(partial, descriptor.path);
      } catch (error) {
        // Restore only into an empty pathname; never overwrite a concurrent valid file.
        if (backup) await link(backup, descriptor.path).catch(() => {});
        throw error;
      }
    } finally {
      await release();
    }
  }
  private async download(descriptor: { url: string; hash: string; path: string }, job: Job) {
    const partial = `${descriptor.path}.${randomUUID()}.partial`;
    let file: FileHandle | undefined;
    const timeout = setTimeout(() => job.controller.abort(), 60 * 60_000);
    try {
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      const response = await this.request(descriptor.url, { signal: job.controller.signal, redirect: 'error' });
      if (!response.ok || !response.body) throw new Error('Model download failed');
      const length = Number(response.headers.get('content-length'));
      job.totalBytes = length > 0 ? length : null;
      if (length > 4_000_000_000) throw new Error('Checkpoint exceeds size limit');
      file = await open(partial, 'wx', 0o600);
      const digest = createHash('sha256');
      for await (const chunk of response.body) {
        job.controller.signal.throwIfAborted();
        job.receivedBytes += chunk.byteLength;
        if (job.receivedBytes > 4_000_000_000) throw new Error('Checkpoint exceeds size limit');
        digest.update(chunk);
        await file.writeFile(chunk);
      }
      job.controller.signal.throwIfAborted();
      if (digest.digest('hex') !== descriptor.hash) throw new Error('Checkpoint checksum mismatch');
      await file.sync();
      await file.close();
      file = undefined;
      job.controller.signal.throwIfAborted();
      await this.publish(descriptor, partial, job.controller.signal);
    } catch (error) {
      job.error = job.controller.signal.aborted
        ? 'Download cancelled'
        : error instanceof Error && error.message.includes('checksum')
          ? 'Checkpoint checksum mismatch'
          : 'Download failed. Existing checkpoints were preserved. Retry or select an installed model.';
    } finally {
      clearTimeout(timeout);
      try {
        await file?.close().catch(() => {});
        await rm(partial, { force: true }).catch(() => {
          job.error = 'Download cleanup failed; existing checkpoints were preserved';
        });
      } finally {
        job.downloading = false;
      }
    }
  }
}
