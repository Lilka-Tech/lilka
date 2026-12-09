import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Injectable } from '@nestjs/common';
import {
  DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES,
  type DotAgentsMemoryHookDefinition,
  type DotAgentsMemoryHookEvent,
  type DotAgentsMemoryHooksFile,
  DotAgentsMemoryHooksFileSchema,
  mergeMemoryHooksFiles,
  parseMemoryHooksFile,
  serializeMemoryHooksFile,
} from '@/server/shared/dotagents/dotagents-memory.schema';
import { DOTAGENTS_LAYOUT } from '@/server/shared/dotagents/dotagents-slug';

export interface MemoryHooksRoot {
  scope: 'subproject' | 'project' | 'user';
  root: string;
}

export interface EffectiveMemoryHooks {
  file: DotAgentsMemoryHooksFile;
  sources: { scope: string; path: string; exists: boolean }[];
}

@Injectable()
export class DotAgentsMemoryHooksService {
  async read(scopeRoot: string): Promise<DotAgentsMemoryHooksFile> {
    const source = await readFile(join(scopeRoot, DOTAGENTS_LAYOUT.memoryHooksFile), 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    return parseMemoryHooksFile(source);
  }

  async write(scopeRoot: string, file: DotAgentsMemoryHooksFile): Promise<string> {
    const path = join(scopeRoot, DOTAGENTS_LAYOUT.memoryHooksFile);
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${process.pid}.tmp`;
    await writeFile(temporary, serializeMemoryHooksFile(DotAgentsMemoryHooksFileSchema.parse(file)), 'utf8');
    await rename(temporary, path);
    return path;
  }

  /** Technical precedence: subproject > project > user (later wins in the merge). */
  async effective(roots: MemoryHooksRoot[]): Promise<EffectiveMemoryHooks> {
    const ordered = orderTechnical(roots);
    const sources: EffectiveMemoryHooks['sources'] = [];
    const files: DotAgentsMemoryHooksFile[] = [];
    for (const entry of [...ordered].reverse()) {
      const path = join(entry.root, DOTAGENTS_LAYOUT.memoryHooksFile);
      const source = await readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      sources.push({ scope: entry.scope, path, exists: source !== null });
      if (source !== null) files.push(parseMemoryHooksFile(source));
    }
    return { file: mergeMemoryHooksFiles(files), sources };
  }

  async definitionsFor(event: DotAgentsMemoryHookEvent, roots: MemoryHooksRoot[]): Promise<DotAgentsMemoryHookDefinition[]> {
    const { file } = await this.effective(roots);
    return (file.hooks[event] ?? []).filter((definition) => definition.enabled);
  }

  internalEventName(event: DotAgentsMemoryHookEvent): string {
    return DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES[event];
  }
}

function orderTechnical(roots: MemoryHooksRoot[]): MemoryHooksRoot[] {
  const order: MemoryHooksRoot['scope'][] = ['subproject', 'project', 'user'];
  return [...roots].sort((a, b) => order.indexOf(a.scope) - order.indexOf(b.scope));
}
