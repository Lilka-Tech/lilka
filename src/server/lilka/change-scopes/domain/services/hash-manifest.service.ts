import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { FileChangeEntry } from '@/server/lilka/conversation-changes/domain/types/file-change.types';
import type { FileManifest, FileManifestEntry } from '../entities/change-baseline-manifest.entity';
import { TextDiffService } from './text-diff.service';

const DEFAULT_EXCLUSIONS = new Set(['node_modules', 'dist', 'build', 'coverage', '.next', '.nuxt', 'vendor', '.turbo', '.cache', '.git']);
const MAX_FILES = 1000;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_CONTENT_BYTES = 50 * 1024 * 1024;
const CONTENT_STORE_THRESHOLD = 1 * 1024 * 1024;

@Injectable()
export class HashManifestService {
  constructor(
    private readonly textDiff: TextDiffService,
    @InjectPinoLogger(HashManifestService.name) private readonly logger: PinoLogger,
  ) {}

  async captureBaseline(projectRoot: string, exclusions?: string[]): Promise<FileManifest> {
    const excluded = exclusions ? new Set(exclusions) : DEFAULT_EXCLUSIONS;
    const manifest: FileManifest = {};
    let fileCount = 0;
    let totalContentBytes = 0;

    const visit = async (directory: string): Promise<void> => {
      if (fileCount >= MAX_FILES) return;
      let entries: import('node:fs').Dirent[];
      try {
        entries = await readdir(directory, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (fileCount >= MAX_FILES) return;
        if (excluded.has(entry.name)) continue;
        const fullPath = join(directory, entry.name);
        if (entry.isDirectory()) {
          await visit(fullPath);
        } else if (entry.isFile()) {
          try {
            const info = await stat(fullPath);
            if (info.size > MAX_FILE_BYTES) continue;
            const content = await readFile(fullPath);
            const hash = createHash('sha256').update(content).digest('hex');
            const relativePath = relative(projectRoot, fullPath).replaceAll('\\', '/');
            const manifestEntry: FileManifestEntry = { hash, size: info.size };
            if (!this.isBinary(content) && info.size <= CONTENT_STORE_THRESHOLD && totalContentBytes + info.size <= MAX_CONTENT_BYTES) {
              manifestEntry.content = content.toString('utf8');
              totalContentBytes += info.size;
            }
            manifest[relativePath] = manifestEntry;
            fileCount += 1;
          } catch {
            // Skip unreadable files
          }
        }
      }
    };

    await visit(projectRoot);
    this.logger.info(`Captured baseline manifest: ${fileCount} files, ${totalContentBytes} bytes content stored`);
    return manifest;
  }

  async computeChanges(projectRoot: string, baseline: FileManifest, exclusions?: string[]): Promise<FileChangeEntry[]> {
    const changes: FileChangeEntry[] = [];
    const currentFiles = new Set<string>();
    const excluded = exclusions ? new Set(exclusions) : DEFAULT_EXCLUSIONS;
    await this.scanCurrentFiles(projectRoot, projectRoot, currentFiles, excluded);

    // Check for modified and deleted files
    for (const [relativePath, entry] of Object.entries(baseline)) {
      const fullPath = join(projectRoot, relativePath);
      if (!currentFiles.has(relativePath)) {
        // File was deleted
        const hunks = entry.content ? this.textDiff.generateDeleteHunks(entry.content) : [];
        changes.push({ path: relativePath, status: 'deleted', hunks });
        continue;
      }
      currentFiles.delete(relativePath);
      try {
        const content = await readFile(fullPath);
        const hash = createHash('sha256').update(content).digest('hex');
        if (hash === entry.hash) continue;
        // File was modified
        const currentContent = this.isBinary(content) ? null : content.toString('utf8');
        const hunks = entry.content && currentContent ? this.textDiff.generateHunks(entry.content, currentContent) : [];
        changes.push({ path: relativePath, status: 'modified', hunks });
      } catch {
        // File became unreadable — treat as deleted
        changes.push({ path: relativePath, status: 'deleted', hunks: [] });
      }
    }

    // Check for new files
    for (const relativePath of currentFiles) {
      const fullPath = join(projectRoot, relativePath);
      try {
        const content = await readFile(fullPath);
        if (this.isBinary(content)) {
          changes.push({ path: relativePath, status: 'added', hunks: [] });
        } else {
          const text = content.toString('utf8');
          const hunks = this.textDiff.generateAddHunks(text);
          changes.push({ path: relativePath, status: 'added', hunks });
        }
      } catch {
        // Skip unreadable
      }
    }

    return changes;
  }

  private async scanCurrentFiles(directory: string, projectRoot: string, files: Set<string>, exclusions: Set<string>): Promise<void> {
    if (files.size >= MAX_FILES) return;
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.size >= MAX_FILES) return;
      if (exclusions.has(entry.name)) continue;
      const fullPath = join(directory, entry.name);
      if (entry.isDirectory()) {
        await this.scanCurrentFiles(fullPath, projectRoot, files, exclusions);
      } else if (entry.isFile()) {
        try {
          const info = await stat(fullPath);
          if (info.size <= MAX_FILE_BYTES) {
            files.add(relative(projectRoot, fullPath).replaceAll('\\', '/'));
          }
        } catch {
          // Skip
        }
      }
    }
  }

  private isBinary(content: Buffer): boolean {
    const check = content.subarray(0, Math.min(8192, content.length));
    return check.includes(0);
  }
}
