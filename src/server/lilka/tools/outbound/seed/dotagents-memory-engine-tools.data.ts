import { z } from 'zod';
import { MemoryEngineDocumentSchema } from '@/server/lilka/memories/domain/memory-engine.types';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';

export type MemoryEngineToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
};

const SCOPE_PROPERTY = { type: 'string', enum: Object.values(MemoryStoreScopeType) };

const spec = (slug: string, description: string, properties: Record<string, unknown>, required: string[]): MemoryEngineToolSpec => ({
  slug,
  description,
  parameters: {
    type: 'object',
    properties: { scopeType: SCOPE_PROPERTY, ...properties },
    required: ['scopeType', ...required],
    additionalProperties: false,
  },
});

export const MEMORY_ENGINE_TOOL_SPECS: readonly MemoryEngineToolSpec[] = [
  spec(
    'configure_chronicle_runtime',
    'Configure the Chronicle Curation model for the captured account and active project/user scope. Does not enable capture or Chronicles and never edits the native agency. Requires a tool-capable model; null removes a disabled binding.',
    { modelId: { anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }] } },
    ['modelId'],
  ),
  spec(
    'memory_engine_read',
    'Read the active scoped memory engine or a draft. The server selects project and private owner.',
    { draftId: { type: 'string' } },
    [],
  ),
  spec(
    'memory_engine_create_draft',
    'Create an owned customization of the active engine. It does not activate the draft.',
    { document: z.toJSONSchema(MemoryEngineDocumentSchema) },
    [],
  ),
  spec(
    'memory_engine_update_draft',
    'Edit an engine draft with its observed revision. Editing invalidates previous evaluations.',
    { draftId: { type: 'string' }, expectedRevision: { type: 'integer', minimum: 1 }, document: z.toJSONSchema(MemoryEngineDocumentSchema) },
    ['draftId', 'expectedRevision', 'document'],
  ),
  spec(
    'memory_engine_evaluate',
    'Evaluate an exact engine draft on the isolated runtime-owned acceptance suite; no real memories or domain operations are changed.',
    { draftId: { type: 'string' } },
    ['draftId'],
  ),
  spec(
    'memory_engine_propose_activation',
    'Submit a successfully evaluated draft to existing Harness Improvements. The existing manual or automatic approval policy applies. No activation bypass.',
    { draftId: { type: 'string' }, title: { type: 'string', maxLength: 200 }, rationale: { type: 'string', maxLength: 4000 } },
    ['draftId'],
  ),
];
