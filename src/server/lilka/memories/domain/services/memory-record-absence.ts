import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { MemoryBackendKind } from '../memory-runtime.types';
import { memoryResultObject } from './memory-result';

/** Exact contracts verified against the pinned runtimes. Transport failures,
 * generic error text and a missing store never count as proof of absence. */
export function memoryRecordAbsent(backend: MemoryBackendKind, scopeId: string, record: Record<string, unknown>, result: unknown, error?: unknown): boolean {
  if (backend === MemoryBackendKind.OPERATIONAL && !error && typeof record.path === 'string') {
    const decoded = memoryResultObject(result);
    if (decoded.native === true && decoded.found === false && decoded.path === record.path && decoded.scopeId === scopeId) return true;
  }
  if (backend === MemoryBackendKind.INVESTIGATIVE && typeof record.drawer_id === 'string' && !error) {
    const decoded = memoryResultObject(result);
    return decoded.error === `Drawer not found: ${record.drawer_id}` && decoded.content === undefined && decoded.document === undefined;
  }
  if (backend === MemoryBackendKind.OPERATIONAL && typeof record.path === 'string' && error instanceof McpError && error.code === -32603) {
    return (
      error.message ===
      `MCP error -32603: page ${record.path} not found in resolved scope lilka/${scopeId} — this scope was auto-resolved from the active project; pass explicit workspace+project if this is a parallel multi-project session where the write may have landed in a different scope`
    );
  }
  return false;
}
