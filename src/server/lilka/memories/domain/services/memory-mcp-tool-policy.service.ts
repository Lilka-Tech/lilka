import { Injectable } from '@nestjs/common';
import { MemoryBackendKind } from '../memory-runtime.types';

export type MemoryToolAccess = 'read' | 'write' | 'forget';

const OPERATIONAL_READ = new Set([
  'memory_status',
  'memory_query',
  'memory_recent',
  'memory_read_page',
  'memory_briefing',
]);
const OPERATIONAL_WRITE = new Set(['memory_write_page', 'memory_feedback']);

const INVESTIGATIVE_READ = new Set([
  'mempalace_status',
  'mempalace_list_wings',
  'mempalace_list_rooms',
  'mempalace_get_taxonomy',
  'mempalace_kg_query',
  'mempalace_kg_timeline',
  'mempalace_kg_stats',
  'mempalace_search',
  'mempalace_check_duplicate',
  'mempalace_get_drawer',
  'mempalace_list_drawers',
  'mempalace_diary_read',
]);
const INVESTIGATIVE_WRITE = new Set([
  'mempalace_kg_add',
  'mempalace_kg_invalidate',
  'mempalace_kg_supersede',
  'mempalace_add_drawer',
  'mempalace_update_drawer',
  'mempalace_checkpoint',
  'mempalace_diary_write',
]);

@Injectable()
export class MemoryMcpToolPolicyService {
  classify(backend: MemoryBackendKind, toolName: string): MemoryToolAccess | null {
    // Destructive maintenance is never included in ordinary agent write access.
    if (backend === MemoryBackendKind.OPERATIONAL && toolName === 'memory_delete_page') return 'forget';
    if (backend === MemoryBackendKind.INVESTIGATIVE && toolName === 'mempalace_delete_drawer') return 'forget';
    const read = backend === MemoryBackendKind.OPERATIONAL ? OPERATIONAL_READ : INVESTIGATIVE_READ;
    if (read.has(toolName)) return 'read';
    const write = backend === MemoryBackendKind.OPERATIONAL ? OPERATIONAL_WRITE : INVESTIGATIVE_WRITE;
    if (write.has(toolName)) return 'write';
    return null;
  }

  filter<T extends { name: string }>(backend: MemoryBackendKind, tools: T[], access: readonly MemoryToolAccess[]): T[] {
    const allowed = new Set(access);
    return tools.filter((tool) => {
      const classification = this.classify(backend, tool.name);
      return classification !== null && allowed.has(classification);
    });
  }

  require(backend: MemoryBackendKind, toolName: string, access: readonly MemoryToolAccess[]): MemoryToolAccess {
    const classification = this.classify(backend, toolName);
    if (!classification) throw new MemoryOperationPolicyError(`Memory MCP tool is not classified for ${backend}: ${toolName}`);
    if (!access.includes(classification)) throw new MemoryOperationPolicyError(`Memory MCP tool requires ${classification} access: ${toolName}`);
    return classification;
  }
}

/** Safe fixed guidance; never echo model arguments or provider diagnostics. */
export class MemoryOperationPolicyError extends Error {
  readonly safeGuidance = 'Operation is not permitted by this memory tool. Discover the exact operation schema for the current stage; a read tool cannot execute writes. Do not retry the same operation through this tool.';
}
