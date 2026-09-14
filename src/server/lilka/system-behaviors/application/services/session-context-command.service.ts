import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import type { LifecycleHookPayload } from '@/server/shared/types/lifecycle-hook';

@Injectable()
export class SessionContextCommandService {
  async execute(payload: LifecycleHookPayload): Promise<string> {
    const cwd = payload.cwd?.trim();
    if (!cwd) return '';
    const chunks: string[] = [];
    const agentsPath = join(cwd, 'AGENTS.md');
    try {
      const content = (await readFile(agentsPath, 'utf8')).trim();
      if (content) chunks.push(`# AGENTS.md\n\n${content}`);
    } catch {
      // Optional project file.
    }
    return chunks.join('\n\n');
  }
}
