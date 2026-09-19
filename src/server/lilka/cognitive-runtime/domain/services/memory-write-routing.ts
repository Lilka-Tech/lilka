import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';
import type { CognitivePolicy } from '../types/cognitive-policy.types';
import { ArgumentClassificationService } from './argument-classification.service';
import { CognitiveOperationUnsupportedError } from './cognitive-operation-error';

/** Existing runtime mutation tools, including persisted legacy/custom definitions. */
export const MEMORY_WRITE_TOOL_NAMES: ReadonlySet<string> = new Set([
  'write_operational_memory',
  'write_investigative_memory',
  'create_memory',
  'update_memory',
  'delete_memory',
  'update_memory_profile',
]);

/** Missing routes preserve the current argument controller; configured routes never imply fallback. */
export function resolveMemoryWriteOperation(
  policy: CognitivePolicy | null | undefined,
  toolName: string,
  schema: ToolParametersSchema,
): 'memory_write' | undefined {
  if (!policy || !MEMORY_WRITE_TOOL_NAMES.has(toolName)) return undefined;
  if (policy.memory.writeMode === 'disabled') throw new CognitiveOperationUnsupportedError('memory_write', 'memory_write_disabled');
  if (!new ArgumentClassificationService().classifyToolParameters(schema).some((parameter) => !parameter.closed)) return undefined;
  const route = policy.routes.memory_write;
  if (!route) return undefined;
  if (route.engines.length === 0) throw new CognitiveOperationUnsupportedError('memory_write', 'operation_disabled');
  return 'memory_write';
}
