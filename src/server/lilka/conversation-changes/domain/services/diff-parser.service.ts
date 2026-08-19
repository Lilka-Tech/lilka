import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DiffHunk, DiffLine, DiffLineType, FileChangeEntry, FileChangeStatus } from '../types/file-change.types';

@Injectable()
export class DiffParserService {
  constructor(
    @InjectPinoLogger(DiffParserService.name)
    private readonly logger: PinoLogger,
  ) {}

  parse(diffOutput: string): FileChangeEntry[] {
    if (!diffOutput.trim()) {
      return [];
    }

    const entries: FileChangeEntry[] = [];
    const fileDiffs = this.splitIntoFileDiffs(diffOutput);

    for (const fileDiff of fileDiffs) {
      const entry = this.parseFileDiff(fileDiff);
      if (entry) {
        entries.push(entry);
      }
    }

    this.logger.info(`Parsed ${entries.length} file change(s)`);
    return entries;
  }

  private splitIntoFileDiffs(diffOutput: string): string[] {
    const diffs: string[] = [];
    const lines = diffOutput.split('\n');
    let currentDiff: string[] = [];

    for (const line of lines) {
      if (line.startsWith('diff --git ') && currentDiff.length > 0) {
        diffs.push(currentDiff.join('\n'));
        currentDiff = [];
      }
      currentDiff.push(line);
    }

    if (currentDiff.length > 0) {
      diffs.push(currentDiff.join('\n'));
    }

    return diffs;
  }

  private parseFileDiff(fileDiff: string): FileChangeEntry | null {
    const lines = fileDiff.split('\n');
    const headerLine = lines[0];

    if (!headerLine?.startsWith('diff --git ')) {
      return null;
    }

    const { path, oldPath, status } = this.parseFileHeader(lines);
    const hunks = this.parseHunks(lines);

    return { path, status, hunks, ...(oldPath ? { oldPath } : {}) };
  }

  private parseFileHeader(lines: string[]): { path: string; oldPath?: string; status: FileChangeStatus } {
    let path = '';
    let oldPath: string | undefined;
    let status: FileChangeStatus = 'modified';
    let isNewFile = false;
    let isDeletedFile = false;
    let renameFrom: string | undefined;
    let renameTo: string | undefined;

    for (const line of lines) {
      if (line.startsWith('diff --git ')) {
        const match = line.match(/^diff --git a\/(.+) b\/(.+)$/);
        if (match) {
          path = match[2];
        }
      } else if (line.startsWith('new file mode')) {
        isNewFile = true;
      } else if (line.startsWith('deleted file mode')) {
        isDeletedFile = true;
      } else if (line.startsWith('rename from ')) {
        renameFrom = line.slice('rename from '.length);
      } else if (line.startsWith('rename to ')) {
        renameTo = line.slice('rename to '.length);
      } else if (line.startsWith('@@')) {
        break;
      }
    }

    if (renameFrom && renameTo) {
      status = 'renamed';
      path = renameTo;
      oldPath = renameFrom;
    } else if (isNewFile) {
      status = 'added';
    } else if (isDeletedFile) {
      status = 'deleted';
    }

    return { path, oldPath, status };
  }

  private parseHunks(lines: string[]): DiffHunk[] {
    const hunks: DiffHunk[] = [];
    let currentHunk: DiffHunk | null = null;
    let oldLineNumber = 0;
    let newLineNumber = 0;

    for (const line of lines) {
      const hunkMatch = line.match(/^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/);

      if (hunkMatch) {
        if (currentHunk) {
          hunks.push(currentHunk);
        }

        const oldStart = Number.parseInt(hunkMatch[1], 10);
        const oldCount = hunkMatch[2] !== undefined ? Number.parseInt(hunkMatch[2], 10) : 1;
        const newStart = Number.parseInt(hunkMatch[3], 10);
        const newCount = hunkMatch[4] !== undefined ? Number.parseInt(hunkMatch[4], 10) : 1;

        oldLineNumber = oldStart;
        newLineNumber = newStart;

        currentHunk = { oldStart, oldCount, newStart, newCount, lines: [] };
        continue;
      }

      if (!currentHunk) {
        continue;
      }

      if (line.startsWith('+')) {
        const diffLine: DiffLine = {
          type: '+' as DiffLineType,
          content: line.slice(1),
          newLineNumber,
        };
        currentHunk.lines.push(diffLine);
        newLineNumber++;
      } else if (line.startsWith('-')) {
        const diffLine: DiffLine = {
          type: '-' as DiffLineType,
          content: line.slice(1),
          oldLineNumber,
        };
        currentHunk.lines.push(diffLine);
        oldLineNumber++;
      } else if (line.startsWith(' ')) {
        const diffLine: DiffLine = {
          type: ' ' as DiffLineType,
          content: line.slice(1),
          oldLineNumber,
          newLineNumber,
        };
        currentHunk.lines.push(diffLine);
        oldLineNumber++;
        newLineNumber++;
      }
    }

    if (currentHunk) {
      hunks.push(currentHunk);
    }

    return hunks;
  }
}
