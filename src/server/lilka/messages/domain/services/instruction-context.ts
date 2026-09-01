import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { renderMemoryScopeContext } from '@/server/lilka/memories/domain/services/memory-context.types';
import { ProviderClassifier } from '@/server/lilka/providers/domain/services/provider-classifier.service';

export type InstructionBlockSource = 'agent' | 'operational' | `skill:${string}` | 'memory:user' | 'memory:project' | 'conversation';

export type InstructionBlock = {
  source: InstructionBlockSource;
  content: string;
  private?: boolean;
};

export function memoryInstructionBlocks(bundle?: MemoryContextBundle | null): InstructionBlock[] {
  const blocks: InstructionBlock[] = [];
  if (bundle?.userMemory) {
    blocks.push({ source: 'memory:user', private: true, content: renderMemoryScopeContext(bundle.userMemory) });
  }
  if (bundle?.projectMemory) {
    blocks.push({ source: 'memory:project', content: renderMemoryScopeContext(bundle.projectMemory) });
  }
  return blocks;
}

export function renderInstructionBlock(block: InstructionBlock): string {
  return `[LILKA INSTRUCTION: ${block.source}]\n${block.content.trim()}`;
}

export function renderInstructionBlocks(blocks: InstructionBlock[]): string {
  return blocks
    .filter((block) => block.content.trim())
    .map(renderInstructionBlock)
    .join('\n\n');
}

export function snapshotInstructionBlocks(blocks: InstructionBlock[]): Array<{ source: InstructionBlockSource; content: string; private: boolean }> {
  return blocks.map((block) => ({ source: block.source, content: block.content, private: block.private === true }));
}

export function resolveSystemMessageMode(providerName?: string | null): 'multiple' | 'single' | 'provider-instructions' {
  const normalized = providerName?.toLowerCase() ?? '';
  if (normalized.endsWith('-account')) return 'provider-instructions';
  if (!ProviderClassifier.isKnown(normalized) || ProviderClassifier.isLocal(normalized)) return 'single';
  return 'multiple';
}
