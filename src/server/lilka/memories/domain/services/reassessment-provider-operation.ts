import type { MemoryCurationWriteEntity } from '../entities/memory-curation-write.entity';
import { MemoryBackendKind } from '../memory-runtime.types';
import type { ReassessmentDecisionInput } from '../reassessment-decision';
import { ReassessmentDecisionInputSchema } from '../reassessment-decision';
import { memoryRecordAbsent } from './memory-record-absence';
import { memoryRecordIdentity, nativeMemoryRecordId } from './memory-record-identity';
import { memoryResultObject } from './memory-result';
import { mempalaceDrawerId } from './mempalace-drawer-id';

/** Builds a fixed-record operation from audited server state, never from model
 * tool arguments. MemPalace updates preserve logical drawer identity. */
export function reassessmentProviderOperation(write: MemoryCurationWriteEntity, proposed: ReassessmentDecisionInput) {
  const decision = ReassessmentDecisionInputSchema.parse(proposed);
  const identity = memoryRecordIdentity(write);
  if (!identity) throw new Error('Reassessment provider identity is unknown');
  const args = write.request ?? {};
  let read: { name: string; args: Record<string, unknown>; recordId?: string };
  let remove: {
    name: string;
    args: Record<string, unknown>;
    recordId?: string;
  };
  let replace: {
    name: string;
    args: Record<string, unknown>;
    recordId?: string;
  };
  let expected: string;
  if (
    write.backend === MemoryBackendKind.OPERATIONAL &&
    write.operation === 'memory_write_page' &&
    typeof args.path === 'string' &&
    typeof args.body === 'string'
  ) {
    const recordId = nativeMemoryRecordId(write);
    const bound = recordId ? { recordId } : {};
    read = { name: 'memory_read_page', args: { path: args.path }, ...bound };
    remove = {
      name: 'memory_delete_page',
      args: { path: args.path },
      ...bound,
    };
    replace = {
      name: 'memory_write_page',
      args: {
        path: args.path,
        body: decision.outcome === 'replace' ? decision.content : '',
      },
      ...bound,
    };
    expected = args.body;
  } else if (write.backend === MemoryBackendKind.INVESTIGATIVE) {
    let drawerId: string;
    if (write.operation === 'mempalace_add_drawer' && typeof args.wing === 'string' && typeof args.room === 'string' && typeof args.content === 'string') {
      drawerId = mempalaceDrawerId(args.wing, args.room, args.content);
    } else if (write.operation === 'mempalace_update_drawer' && typeof args.drawer_id === 'string' && typeof args.content === 'string') {
      drawerId = args.drawer_id;
    } else throw new Error('Reassessment provider operation is unsupported');
    read = { name: 'mempalace_get_drawer', args: { drawer_id: drawerId } };
    remove = { name: 'mempalace_delete_drawer', args: { drawer_id: drawerId } };
    replace = {
      name: 'mempalace_update_drawer',
      args: {
        drawer_id: drawerId,
        content: decision.outcome === 'replace' ? decision.content : '',
      },
    };
    expected = args.content as string;
  } else throw new Error('Reassessment provider operation is unsupported');
  return {
    identity,
    read,
    mutation: decision.outcome === 'remove' ? remove : replace,
    backend: write.backend,
    scopeId: write.scopeId!,
    access: decision.outcome === 'remove' ? ('forget' as const) : ('write' as const),
    expected,
    desired: decision.outcome === 'replace' ? decision.content : null,
  };
}

/** A provider acknowledgement is insufficient: classify a fresh record read.
 * Missing replacement targets are conflicts, never permission to recreate. */
export function reassessmentProviderState(
  plan: ReturnType<typeof reassessmentProviderOperation>,
  result: unknown,
  error?: unknown,
): 'desired' | 'original' | 'conflict' | 'unknown' {
  if (memoryRecordAbsent(plan.backend, plan.scopeId, plan.read.args, result, error)) return plan.desired === null ? 'desired' : 'conflict';
  if (error) return 'unknown';
  const object = memoryResultObject(result);
  if ((result && typeof result === 'object' && 'isError' in result && result.isError === true) || object.success === false || object.error) return 'unknown';
  const observed = object.body ?? object.content ?? object.document;
  if (typeof observed !== 'string') return 'unknown';
  if (plan.desired !== null && observed === plan.desired) return 'desired';
  if (observed === plan.expected) return 'original';
  return 'conflict';
}
