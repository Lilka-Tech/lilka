import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { chmod, lstat, mkdir, mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { fetch as undiciFetch } from 'undici';
import { ACP_REGISTRY_ID_PATTERN } from '@/server/shared/types/acp-registry-id';
import { resolveLilkaDataDirectory } from '../../../../shared/helpers/lilka-data-directory';
import type { AcpRegistryBinaryPlatform } from '../types/acp-registry.types';

export type InstalledBinarySpec = {
  command: string;
  args: string[];
  envData: Record<string, string>;
};

@Injectable()
export class AcpInstallService {
  constructor(
    @InjectPinoLogger(AcpInstallService.name)
    private readonly logger: PinoLogger,
  ) {}

  getInstallRoot(registryId: string): string {
    if (!ACP_REGISTRY_ID_PATTERN.test(registryId)) throw new BadRequestException('Identificador de registry ACP inválido.');
    return join(resolveLilkaDataDirectory(), 'acp', registryId);
  }

  private async assertInstallPath(registryId: string): Promise<string> {
    const installRoot = this.getInstallRoot(registryId);
    for (const path of [resolveLilkaDataDirectory(), join(resolveLilkaDataDirectory(), 'acp'), installRoot]) {
      try {
        if ((await lstat(path)).isSymbolicLink()) throw new BadRequestException('A instalação ACP não pode atravessar links simbólicos.');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    return installRoot;
  }

  async removeInstall(registryId: string): Promise<void> {
    await this.removeInstallAtomically(registryId, async () => undefined);
  }

  async removeInstallAtomically<T>(registryId: string, commit: () => Promise<T>): Promise<T> {
    const installRoot = await this.assertInstallPath(registryId);
    try {
      await lstat(installRoot);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return commit();
      throw error;
    }
    const temporary = await mkdtemp(join(resolveLilkaDataDirectory(), 'acp', '.lilka-removal-'));
    const backup = join(temporary, 'previous');
    let backedUp = false;
    let committed = false;
    try {
      await rename(installRoot, backup);
      backedUp = true;
      const result = await commit();
      committed = true;
      return result;
    } catch (error) {
      if (backedUp) {
        try {
          await rename(backup, installRoot);
          backedUp = false;
        } catch (rollbackError) {
          throw new AggregateError([error, rollbackError], `ACP recovery required; preserved backup: ${backup}`);
        }
      }
      throw error;
    } finally {
      // Do not report a committed deletion as failed because temporary cleanup failed.
      if (committed || !backedUp)
        await rm(temporary, { recursive: true, force: true }).catch((error) =>
          this.logger.warn(`ACP temporary cleanup pending: ${temporary}: ${String(error)}`),
        );
    }
  }

  async installBinary(registryId: string, platformSpec: AcpRegistryBinaryPlatform): Promise<InstalledBinarySpec> {
    const installRoot = await this.assertInstallPath(registryId);
    await rm(installRoot, { recursive: true, force: true });
    await mkdir(installRoot, { recursive: true });

    const archivePath = join(installRoot, basename(new URL(platformSpec.archive).pathname) || 'archive.bin');
    this.logger.info(`Downloading ACP binary for ${registryId} from ${platformSpec.archive}`);

    await this.downloadArchive(platformSpec.archive, archivePath);
    if (platformSpec.sha256) {
      await this.verifySha256(archivePath, platformSpec.sha256);
    } else {
      this.logger.warn(`ACP registry did not provide a SHA-256 for ${registryId}; skipping checksum verification`);
    }
    await this.extractArchive(archivePath, installRoot);

    const commandPath = resolve(installRoot, platformSpec.cmd);
    if (!(await this.pathExists(commandPath))) {
      throw new Error(`Comando esperado não encontrado após extração: ${platformSpec.cmd}`);
    }

    if (process.platform !== 'win32') {
      await chmod(commandPath, 0o755);
    }

    return {
      command: commandPath,
      args: platformSpec.args ?? [],
      envData: platformSpec.env ?? {},
    };
  }

  private async verifySha256(filePath: string, expected: string): Promise<void> {
    const hash = createHash('sha256');
    hash.update(await readFile(filePath));
    const actual = hash.digest('hex');
    if (actual !== expected) {
      throw new Error(`Checksum inválido para binário ACP (esperado ${expected}, recebido ${actual}).`);
    }
  }

  private async downloadArchive(url: string, destination: string): Promise<void> {
    // Bun's fetch stream has stalled on large Cursor archives on macOS. curl is
    // available on the supported Unix desktop targets and handles redirects,
    // retries, and streaming to disk without holding the server request open.
    if (process.platform !== 'win32') {
      await new Promise<void>((resolveDownload, rejectDownload) => {
        const child = spawn('curl', ['--fail', '--location', '--max-time', '120', '--output', destination, url], { stdio: ['ignore', 'ignore', 'pipe'] });
        let stderr = '';
        child.stderr?.on('data', (chunk: Buffer) => {
          stderr += chunk.toString();
        });
        child.once('error', (error) => rejectDownload(error));
        child.once('close', (code) => {
          if (code === 0) resolveDownload();
          else rejectDownload(new Error(stderr.trim() || `Falha ao baixar binário ACP com curl (código ${code ?? 'desconhecido'}).`));
        });
      });
      return;
    }

    const response = await undiciFetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error(`Falha ao baixar binário ACP (${response.status}).`);
    }
    await pipeline(response.body, createWriteStream(destination));
  }

  private async extractArchive(archivePath: string, installRoot: string): Promise<void> {
    const lower = archivePath.toLowerCase();
    if (lower.endsWith('.zip')) {
      const unzipResult = spawnSync('unzip', ['-o', archivePath, '-d', installRoot], {
        stdio: 'pipe',
        encoding: 'utf8',
      });
      if (unzipResult.status === 0) {
        return;
      }

      if (process.platform === 'win32') {
        const psPath = archivePath.replace(/'/g, "''");
        const psDest = installRoot.replace(/'/g, "''");
        const psResult = spawnSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -Path '${psPath}' -DestinationPath '${psDest}' -Force`], {
          stdio: 'pipe',
          encoding: 'utf8',
        });
        if (psResult.status !== 0) {
          throw new Error(psResult.stderr || unzipResult.stderr || 'Falha ao extrair arquivo ZIP.');
        }
        return;
      }

      throw new Error(unzipResult.stderr || 'Falha ao extrair arquivo ZIP.');
    }

    const result = spawnSync('tar', ['-xf', archivePath, '-C', installRoot], { stdio: 'pipe', encoding: 'utf8' });
    if (result.status !== 0) {
      throw new Error(result.stderr || 'Falha ao extrair arquivo TAR.');
    }
  }

  private async pathExists(targetPath: string): Promise<boolean> {
    try {
      await stat(targetPath);
      return true;
    } catch {
      return false;
    }
  }
}
