import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { renderMemoryScopeInstructions } from '@/server/lilka/memories/domain/services/memory-context.types';
import { ProviderClassifier } from '@/server/lilka/providers/domain/services/provider-classifier.service';

export type InstructionBlockSource = 'agent' | 'operational' | 'knowledge' | 'task' | `skill:${string}` | 'memory:user' | 'memory:project' | 'conversation';

export function taskMissionInstructionBlock(content: string): InstructionBlock | null {
  const trimmed = content.trim();
  return trimmed ? { source: 'task', content: `Original task (do not modify):\n${trimmed}` } : null;
}

export function knowledgeInstructionBlock(content: string): InstructionBlock | null {
  const trimmed = content.trim();
  return trimmed ? { source: 'knowledge', content: trimmed } : null;
}

export type InstructionBlock = {
  source: InstructionBlockSource;
  content: string;
  private?: boolean;
};

export function memoryInstructionBlocks(bundle?: MemoryContextBundle | null): InstructionBlock[] {
  const blocks: InstructionBlock[] = [];
  if (bundle?.userMemory) {
    const content = renderMemoryScopeInstructions(bundle.userMemory);
    if (content) blocks.push({ source: 'memory:user', private: true, content: `USER memory (private; preferences that are not project facts):\n${content}` });
  }
  if (bundle?.projectMemory) {
    const content = renderMemoryScopeInstructions(bundle.projectMemory);
    if (content)
      blocks.push({
        source: 'memory:project',
        content: `PROJECT memory (only for the active project; use it over USER memory for project-specific facts):\n${content}`,
      });
  }
  return blocks;
}

export function renderInstructionBlock(block: InstructionBlock): string {
  return block.content.trim();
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
