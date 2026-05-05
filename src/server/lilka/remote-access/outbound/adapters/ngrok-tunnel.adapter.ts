import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { request } from 'undici';
import { TunnelProviderContract } from '../../domain/contracts/tunnel-provider.contract';
import { RemoteAccessSettingsEntity } from '../../domain/entities/remote-access-settings.entity';
import { TunnelStatusEntity } from '../../domain/entities/remote-access-status.entity';

type SpawnProcess = typeof spawn;

@Injectable()
export class NgrokTunnelAdapter extends TunnelProviderContract implements OnApplicationShutdown {
  private process: ChildProcessWithoutNullStreams | null = null;
  private status = new TunnelStatusEntity();
  private spawnProcess: SpawnProcess = spawn;
  private readonly emitter = new EventEmitter();
  private stdoutListener: ((chunk: Buffer) => void) | null = null;
  private stderrListener: ((chunk: Buffer) => void) | null = null;

  setSpawnProcessForTest(spawnProcess: SpawnProcess): void {
    this.spawnProcess = spawnProcess;
  }

  async start(settings: RemoteAccessSettingsEntity): Promise<TunnelStatusEntity> {
    if (this.process && this.status.running) return this.status;

    this.status = new TunnelStatusEntity();
    this.status.localUrl = `http://localhost:${settings.localPort}`;
    this.status.startedAt = new Date();
    this.status.running = true;
    this.emitStatusChange();

    const args = ['http', String(settings.localPort), '--log=stdout'];
    if (settings.ngrokRegion) args.push('--region', settings.ngrokRegion);

    this.process = this.spawnProcess(settings.ngrokBinaryPath, args, {
      env: {
        ...process.env,
        // biome-ignore lint/complexity/useLiteralKeys: ngrok reads this environment variable name.
        ...(settings.ngrokAuthToken ? { ['NGROK_AUTHTOKEN']: settings.ngrokAuthToken } : {}),
      },
    });

    this.stdoutListener = (chunk: Buffer) => this.captureOutput(String(chunk));
    this.stderrListener = (chunk: Buffer) => this.captureOutput(String(chunk));
    this.process.stdout.on('data', this.stdoutListener);
    this.process.stderr.on('data', this.stderrListener);

    this.process.once('exit', () => {
      this.removeListeners();
      this.process = null;
      this.status.running = false;
      this.emitStatusChange();
    });
    this.process.once('error', (error) => {
      this.removeListeners();
      this.status.lastError = error.message;
      this.status.running = false;
      this.process = null;
      this.emitStatusChange();
    });

    await this.waitForPublicUrl();
    this.emitStatusChange();
    return this.status;
  }

  async stop(): Promise<TunnelStatusEntity> {
    if (this.process) {
      this.removeListeners();
      this.process.kill();
      this.process = null;
    }
    this.status.running = false;
    this.emitStatusChange();
    return this.status;
  }

  getStatus(): TunnelStatusEntity {
    return this.status;
  }

  onStatusChange(listener: () => void): () => void {
    this.emitter.on('status-change', listener);
    return () => this.emitter.off('status-change', listener);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  extractPublicUrl(output: string): string | null {
    const match = output.match(/https:\/\/[a-zA-Z0-9.-]+\.ngrok(?:-free)?\.app/);
    return match?.[0] ?? null;
  }

  private captureOutput(output: string): void {
    const publicUrl = this.extractPublicUrl(output);
    let changed = false;
    if (publicUrl && publicUrl !== this.status.publicUrl) {
      this.status.publicUrl = publicUrl;
      changed = true;
    }
    if (/error|failed/i.test(output)) {
      const lastError = output.trim().slice(0, 500);
      if (lastError !== this.status.lastError) {
        this.status.lastError = lastError;
        changed = true;
      }
    }
    if (changed) this.emitStatusChange();
  }

  private async waitForPublicUrl(): Promise<void> {
    const startedAt = Date.now();
    while (!this.status.publicUrl && Date.now() - startedAt < 5000) {
      await this.readNgrokApi();
      if (this.status.publicUrl) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  private async readNgrokApi(): Promise<void> {
    try {
      const response = await request('http://127.0.0.1:4040/api/tunnels', { method: 'GET' });
      const body = (await response.body.json()) as { tunnels?: Array<Record<string, string | undefined>> };
      // biome-ignore lint/complexity/useLiteralKeys: ngrok local API returns public_url.
      const publicUrl = body.tunnels?.find((tunnel) => tunnel['public_url']?.startsWith('https://'))?.['public_url'] ?? null;
      if (publicUrl && publicUrl !== this.status.publicUrl) {
        this.status.publicUrl = publicUrl;
        this.emitStatusChange();
      }
    } catch {
      return;
    }
  }

  private emitStatusChange(): void {
    this.emitter.emit('status-change');
  }

  private removeListeners(): void {
    if (this.process) {
      if (this.stdoutListener) {
        this.process.stdout.off('data', this.stdoutListener);
        this.stdoutListener = null;
      }
      if (this.stderrListener) {
        this.process.stderr.off('data', this.stderrListener);
        this.stderrListener = null;
      }
    }
  }
}
