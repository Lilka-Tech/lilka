import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream, existsSync, lstatSync } from 'node:fs';
import { access, chmod, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { fetch as undiciFetch } from 'undici';
import { MemoryBackendKind } from '../memory-runtime.types';
import { type MemoryRuntimeArtifact, MemoryRuntimeCatalogService } from './memory-runtime-catalog.service';
import { MEM_PALACE_EMBEDDING_ASSET, MEM_PALACE_EMBEDDING_EXTRACT, MEM_PALACE_EMBEDDING_VERIFY } from './mempalace-embedding-bootstrap';

export type InstalledMemoryRuntime = {
  backend: MemoryBackendKind;
  version: string;
  command: string;
  installRoot: string;
  embeddingAssetsPresent?: boolean;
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
    let embeddingAssetsPresent: boolean | undefined;
    if (backend === MemoryBackendKind.INVESTIGATIVE) {
      const assets = join(installRoot, MEM_PALACE_EMBEDDING_ASSET.directory);
      try {
        embeddingAssetsPresent =
          [assets, join(assets, 'onnx')].every((path) => lstatSync(path).isDirectory()) &&
          MEM_PALACE_EMBEDDING_ASSET.files.every((name) => {
            const stat = lstatSync(join(assets, 'onnx', name));
            return stat.isFile() && stat.size > 0;
          });
      } catch {
        embeddingAssetsPresent = false;
      }
    }
    // Presence is a cheap status check, not integrity verification. Startup hashes every asset.
    return { backend, version: artifact.version, command, installRoot, embeddingAssetsPresent };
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
      if (backend === MemoryBackendKind.INVESTIGATIVE) await this.prepareEmbeddingAssets(installRoot);
      return { backend, version: artifact.version, command, installRoot };
    }

    await mkdir(backendRoot, { recursive: true });
    const stagingRoot = join(backendRoot, `.install-${artifact.version}-${randomUUID()}`);
    await mkdir(stagingRoot, { recursive: true });
    try {
      if (artifact.kind === 'archive') await this.installArchive(artifact, stagingRoot);
      else await this.installPythonPackage(artifact, stagingRoot);
      if (backend === MemoryBackendKind.INVESTIGATIVE) await this.prepareEmbeddingAssets(stagingRoot);

      const stagedCommand = join(stagingRoot, artifact.executable);
      if (!(await this.pathExists(stagedCommand))) throw new Error(`Memory runtime executable was not installed: ${artifact.executable}`);
      if (process.platform !== 'win32') await chmod(stagedCommand, 0o755);
      await this.verifyExecutable(stagedCommand, artifact);
      await rm(installRoot, { recursive: true, force: true });
      await rename(stagingRoot, installRoot);
      if (artifact.kind === 'python-package') await this.relocatePythonScripts(stagingRoot, installRoot);
      await this.verifyExecutable(command, artifact);
      this.logger.info(`Installed ${backend} memory runtime ${artifact.version}`);
      return { backend, version: artifact.version, command, installRoot };
    } catch (error) {
      await rm(stagingRoot, { recursive: true, force: true });
      throw error;
    }
  }

  private async prepareEmbeddingAssets(installRoot: string): Promise<void> {
    const python = join(installRoot, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
    const destination = join(installRoot, MEM_PALACE_EMBEDDING_ASSET.directory);
    if (await this.pathExists(destination)) {
      await this.run(python, ['-c', MEM_PALACE_EMBEDDING_VERIFY, destination]);
      return;
    }
    const parent = dirname(destination);
    await mkdir(parent, { recursive: true });
    const staging = join(parent, `.prepare-${randomUUID()}`);
    await mkdir(staging, { mode: 0o700 });
    try {
      const archive = join(staging, 'onnx.tar.gz');
      const extracted = join(staging, 'assets');
      await this.download(MEM_PALACE_EMBEDDING_ASSET.url, archive, MEM_PALACE_EMBEDDING_ASSET.archiveBytes);
      await this.run(python, ['-c', MEM_PALACE_EMBEDDING_EXTRACT, archive, extracted]);
      await this.run(python, ['-c', MEM_PALACE_EMBEDDING_VERIFY, extracted]);
      // Never replace an existing asset directory that another runtime may use.
      try {
        await rename(extracted, destination);
      } catch (error) {
        if (!(await this.pathExists(destination))) throw error;
        await this.run(python, ['-c', MEM_PALACE_EMBEDDING_VERIFY, destination]);
      }
    } finally {
      await rm(staging, { recursive: true, force: true });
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

  private async installPythonPackage(artifact: MemoryRuntimeArtifact, stagingRoot: string): Promise<void> {
    if (!artifact.package) throw new Error('MemPalace runtime package is missing');
    const uv = process.env.LILKA_UV_PATH?.trim() || 'uv';
    const python = process.platform === 'win32' ? join(stagingRoot, 'Scripts', 'python.exe') : join(stagingRoot, 'bin', 'python');
    if (await this.commandAvailable(uv, ['--version'])) {
      await this.run(uv, ['venv', '--python', '3.12', stagingRoot]);
      await this.run(uv, ['pip', 'install', '--python', python, artifact.package]);
      return;
    }

    const hostPython = await this.resolveHostPython();
    if (!hostPython) {
      throw new Error('MemPalace installation requires uv or Python 3.9+. Install uv, or set LILKA_UV_PATH to its executable.');
    }
    await this.run(hostPython.command, [...hostPython.prefix, '-m', 'venv', stagingRoot]);
    await this.run(python, ['-m', 'pip', 'install', artifact.package]);
  }

  private async resolveHostPython(): Promise<{ command: string; prefix: string[] } | null> {
    const candidates =
      process.platform === 'win32'
        ? [
            { command: 'py', prefix: ['-3.12'] },
            { command: 'py', prefix: ['-3'] },
            { command: 'python', prefix: [] },
          ]
        : [
            { command: 'python3.12', prefix: [] },
            { command: 'python3', prefix: [] },
            { command: 'python', prefix: [] },
          ];
    for (const candidate of candidates) {
      try {
        const version = await this.run(candidate.command, [
          ...candidate.prefix,
          '-c',
          'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")',
        ]);
        const [major, minor] = version.trim().split('.').map(Number);
        if (major > 3 || (major === 3 && minor >= 9)) return candidate;
      } catch {}
    }
    return null;
  }

  private async commandAvailable(command: string, args: string[]): Promise<boolean> {
    try {
      await this.run(command, args);
      return true;
    } catch {
      return false;
    }
  }

  private async verifyExecutable(command: string, artifact: MemoryRuntimeArtifact): Promise<void> {
    const output =
      artifact.kind === 'python-package'
        ? await this.run(process.platform === 'win32' ? join(dirname(command), 'python.exe') : join(dirname(command), 'python'), [
            '-c',
            "import importlib.metadata; print(importlib.metadata.version('mempalace'))",
          ])
        : await this.run(command, ['--version']);
    if (!output.toLowerCase().includes(artifact.version)) {
      throw new Error(`${artifact.backend} version check did not report ${artifact.version}`);
    }
  }

  private async relocatePythonScripts(previousRoot: string, installRoot: string): Promise<void> {
    const scriptsRoot = process.platform === 'win32' ? join(installRoot, 'Scripts') : join(installRoot, 'bin');
    for (const name of await readdir(scriptsRoot)) {
      const scriptPath = join(scriptsRoot, name);
      let content: string;
      try {
        content = await readFile(scriptPath, 'utf8');
      } catch {
        continue;
      }
      if (!content.includes(previousRoot)) continue;
      await writeFile(scriptPath, content.replaceAll(previousRoot, installRoot), 'utf8');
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
