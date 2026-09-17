import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { access, chmod, mkdir, readFile, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { fetch as undiciFetch } from 'undici';
import { MemoryBackendKind } from '../memory-runtime.types';
import { type MemoryRuntimeArtifact, MemoryRuntimeCatalogService } from './memory-runtime-catalog.service';

export type InstalledMemoryRuntime = {
  backend: MemoryBackendKind;
  version: string;
  command: string;
  installRoot: string;
};

@Injectable()
export class MemoryRuntimeInstallService {
  private readonly installBase: string;
  private readonly installing = new Map<MemoryBackendKind, Promise<InstalledMemoryRuntime>>();

  constructor(
    @InjectPinoLogger(MemoryRuntimeInstallService.name) private readonly logger: PinoLogger,
    private readonly catalog: MemoryRuntimeCatalogService,
  ) {
    this.installBase = resolve(process.env.LILKA_MEMORY_RUNTIME_ROOT?.trim() || join(homedir(), '.lilka', 'runtimes', 'memory'));
  }

  resolveInstalled(backend: MemoryBackendKind): InstalledMemoryRuntime | null {
    const artifact = this.catalog.resolve(backend);
    const installRoot = join(this.installBase, backend, artifact.version);
    const command = join(installRoot, artifact.executable);
    if (!this.pathExistsSync(command)) return null;
    return { backend, version: artifact.version, command, installRoot };
  }

  async install(backend: MemoryBackendKind): Promise<InstalledMemoryRuntime> {
    const existing = this.installing.get(backend);
    if (existing) return existing;
    const installation = this.installOnce(backend).finally(() => this.installing.delete(backend));
    this.installing.set(backend, installation);
    return installation;
  }

  private async installOnce(backend: MemoryBackendKind): Promise<InstalledMemoryRuntime> {
    const artifact = this.catalog.resolve(backend);
    const backendRoot = join(this.installBase, backend);
    const installRoot = join(backendRoot, artifact.version);
    const command = join(installRoot, artifact.executable);
    if (await this.pathExists(command)) {
      return { backend, version: artifact.version, command, installRoot };
    }

    await mkdir(backendRoot, { recursive: true });
    const stagingRoot = join(backendRoot, `.install-${artifact.version}-${randomUUID()}`);
    await mkdir(stagingRoot, { recursive: true });
    try {
      await this.installArchive(artifact, stagingRoot);

      const stagedCommand = join(stagingRoot, artifact.executable);
      if (!(await this.pathExists(stagedCommand))) throw new Error(`Memory runtime executable was not installed: ${artifact.executable}`);
      if (process.platform !== 'win32') await chmod(stagedCommand, 0o755);
      await this.verifyExecutable(stagedCommand, artifact);
      await rm(installRoot, { recursive: true, force: true });
      await rename(stagingRoot, installRoot);
      await this.verifyExecutable(command, artifact);
      this.logger.info(`Installed ${backend} memory runtime ${artifact.version}`);
      return { backend, version: artifact.version, command, installRoot };
    } catch (error) {
      await rm(stagingRoot, { recursive: true, force: true });
      throw error;
    }
  }

  private async installArchive(artifact: MemoryRuntimeArtifact, stagingRoot: string): Promise<void> {
    if (!artifact.archiveUrl || !artifact.sha256) throw new Error('Memory runtime archive is missing URL or checksum');
    const archivePath = join(stagingRoot, basename(new URL(artifact.archiveUrl).pathname));
    await this.download(artifact.archiveUrl, archivePath);
    const actual = createHash('sha256')
      .update(await readFile(archivePath))
      .digest('hex');
    if (actual !== artifact.sha256) throw new Error(`Invalid ${artifact.backend} checksum: expected ${artifact.sha256}, received ${actual}`);
    await this.run(
      process.platform === 'win32' ? 'powershell' : 'tar',
      process.platform === 'win32'
        ? [
            '-NoProfile',
            '-Command',
            `Expand-Archive -LiteralPath '${archivePath.replaceAll("'", "''")}' -DestinationPath '${stagingRoot.replaceAll("'", "''")}' -Force`,
          ]
        : ['-xf', archivePath, '-C', stagingRoot],
    );
    await rm(archivePath, { force: true });
  }

  private async verifyExecutable(command: string, artifact: MemoryRuntimeArtifact): Promise<void> {
    const output = await this.run(command, ['--version']);
    if (!output.toLowerCase().includes(artifact.version)) {
      throw new Error(`${artifact.backend} version check did not report ${artifact.version}`);
    }
  }

  private async download(url: string, destination: string, expectedBytes?: number): Promise<void> {
    const response = await undiciFetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error(`Memory runtime download failed (${response.status})`);
    }
    let received = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        received += chunk.length;
        if (expectedBytes !== undefined && received > expectedBytes) {
          callback(new Error('Memory runtime download exceeds expected size'));
        } else callback(null, chunk);
      },
    });
    await pipeline(response.body, limit, createWriteStream(destination));
    if (expectedBytes !== undefined && received !== expectedBytes) throw new Error('Memory runtime download is incomplete');
  }

  private run(command: string, args: string[]): Promise<string> {
    return new Promise((resolveRun, rejectRun) => {
      const child = spawn(command, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
      child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
      child.once('error', rejectRun);
      child.once('close', (code) => {
        if (code === 0) resolveRun(`${stdout}\n${stderr}`.trim());
        else rejectRun(new Error(stderr.trim() || `${command} exited with code ${code ?? 'unknown'}`));
      });
    });
  }

  private async pathExists(target: string): Promise<boolean> {
    try {
      await access(target);
      return true;
    } catch {
      return false;
    }
  }

  private pathExistsSync(target: string): boolean {
    return existsSync(target);
  }
}
