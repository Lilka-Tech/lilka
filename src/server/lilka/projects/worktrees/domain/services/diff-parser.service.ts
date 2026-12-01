import { Injectable } from '@nestjs/common';
import type { DiffHunk, DiffLine, FileChangeEntry, FileChangeStatus } from '../file-change.types';

@Injectable()
export class DiffParserService {
  parse(diffOutput: string): FileChangeEntry[] {
    if (!diffOutput.trim()) return [];
    return diffOutput
      .split(/(?=^diff --git )/m)
      .map((diff) => this.parseFileDiff(diff))
      .filter((entry): entry is FileChangeEntry => Boolean(entry));
  }

  private parseFileDiff(fileDiff: string): FileChangeEntry | null {
    const lines = fileDiff.trimEnd().split('\n');
    if (!lines[0]?.startsWith('diff --git ')) return null;
    const header = this.parseFileHeader(lines);
    return { ...header, hunks: this.parseHunks(lines) };
  }

  private parseFileHeader(lines: string[]): { path: string; oldPath?: string; status: FileChangeStatus } {
    let path = '';
    let status: FileChangeStatus = 'modified';
    let renameFrom: string | undefined;
    let renameTo: string | undefined;
    for (const line of lines) {
      const match = line.match(/^diff --git a\/(.+) b\/(.+)$/);
      if (match) path = match[2];
      else if (line.startsWith('new file mode')) status = 'added';
      else if (line.startsWith('deleted file mode')) status = 'deleted';
      else if (line.startsWith('rename from ')) renameFrom = line.slice(12);
      else if (line.startsWith('rename to ')) renameTo = line.slice(10);
      else if (line.startsWith('@@')) break;
    }
    if (renameFrom && renameTo) return { path: renameTo, oldPath: renameFrom, status: 'renamed' };
    return { path, status };
  }

  private parseHunks(lines: string[]): DiffHunk[] {
    const hunks: DiffHunk[] = [];
    let current: DiffHunk | null = null;
    let oldLine = 0;
    let newLine = 0;
    for (const line of lines) {
      const match = line.match(/^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/);
      if (match) {
        if (current) hunks.push(current);
        oldLine = Number(match[1]);
        newLine = Number(match[3]);
        current = {
          oldStart: oldLine,
          oldCount: match[2] === undefined ? 1 : Number(match[2]),
          newStart: newLine,
          newCount: match[4] === undefined ? 1 : Number(match[4]),
          lines: [],
        };
      } else if (current && line.startsWith('+')) {
        current.lines.push({ type: '+', content: line.slice(1), newLineNumber: newLine++ });
      } else if (current && line.startsWith('-')) {
        current.lines.push({ type: '-', content: line.slice(1), oldLineNumber: oldLine++ });
      } else if (current && line.startsWith(' ')) {
        const part: DiffLine = { type: ' ', content: line.slice(1), oldLineNumber: oldLine++, newLineNumber: newLine++ };
        current.lines.push(part);
      }
    }
    if (current) hunks.push(current);
    return hunks;
  }
}
