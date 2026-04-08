import { mkdir, opendir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { validatePath } from '@/server/modules/shared/common/utils/file.util';

export interface DirectoryEntry {
  name: string;
  isDirectory: boolean;
  size: number;
  mtime: string;
}

export interface FileStat {
  size: number;
  created: string;
  modified: string;
  accessed: string;
  isDirectory: boolean;
  isFile: boolean;
}

const MIME_MAP: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.zip': 'application/zip',
};

@Injectable()
export class FilesystemService {
  async listDirectory(dirPath: string): Promise<DirectoryEntry[]> {
    const validatedPath = validatePath(dirPath);
    const dir = await opendir(validatedPath);
    const entries: DirectoryEntry[] = [];

    for await (const entry of dir) {
      const fullPath = join(validatedPath, entry.name);
      try {
        const stats = await stat(fullPath);
        entries.push({
          name: entry.name,
          isDirectory: entry.isDirectory(),
          size: stats.size,
          mtime: stats.mtime.toISOString(),
        });
      } catch {
        // Skip entries we can't stat
      }
    }

    entries.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return entries;
  }

  async readFile(filePath: string): Promise<string> {
    const validatedPath = validatePath(filePath);
    return readFile(validatedPath, 'utf-8');
  }

  async readFileBinary(filePath: string): Promise<{ base64: string; mimeType: string }> {
    const validatedPath = validatePath(filePath);
    const ext = extname(validatedPath).toLowerCase();
    const mimeType = MIME_MAP[ext] || 'application/octet-stream';
    const buffer = await readFile(validatedPath);
    return { base64: buffer.toString('base64'), mimeType };
  }

  async getFileStat(filePath: string): Promise<FileStat> {
    const validatedPath = validatePath(filePath);
    const stats = await stat(validatedPath);
    return {
      size: stats.size,
      created: stats.birthtime?.toISOString() || 'N/A',
      modified: stats.mtime.toISOString(),
      accessed: stats.atime.toISOString(),
      isDirectory: stats.isDirectory(),
      isFile: stats.isFile(),
    };
  }

  async writeFile(filePath: string, content: string): Promise<{ success: boolean }> {
    const validatedPath = validatePath(filePath);
    const dir = dirname(validatedPath);
    await mkdir(dir, { recursive: true });
    await writeFile(validatedPath, content, 'utf-8');
    return { success: true };
  }
}
