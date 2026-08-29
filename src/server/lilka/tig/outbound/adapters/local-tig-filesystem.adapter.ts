import { access, mkdir, realpath, rm } from 'node:fs/promises';
import { Injectable } from '@nestjs/common';
import { TigFilesystemContract } from '../../domain/contracts/tig-filesystem.contract';

@Injectable()
export class LocalTigFilesystemAdapter extends TigFilesystemContract {
  ensureDirectory(path: string): Promise<void> { return mkdir(path, { recursive: true }).then(() => undefined); }
  async exists(path: string): Promise<boolean> { try { await access(path); return true; } catch { return false; } }
  removeDirectory(path: string): Promise<void> { return rm(path, { recursive: true, force: true }); }
  realpath(path: string): Promise<string> { return realpath(path); }
}
