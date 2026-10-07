import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { MemoryEngineEvolutionService } from '@/server/lilka/improvements/domain/services/memory-engine-evolution.service';
import { type MemoryEngineDocument, MemoryEngineDocumentSchema } from '@/server/lilka/memories/domain/memory-engine.types';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { WORKSPACE_TOOL_GROUP } from '@/server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { registerTools } from '../register-tool';

export const MEMORY_ENGINE_WORKSPACE_TOOL_NAMES = [
  'memory_engine_read',
  'memory_engine_create_draft',
  'memory_engine_update_draft',
  'memory_engine_evaluate',
  'memory_engine_propose_activation',
] as const;
type EngineToolInput = {
  scopeType: MemoryStoreScopeType;
  draftId?: string;
  document?: MemoryEngineDocument;
  expectedRevision?: number;
  title?: string;
  rationale?: string;
  __activeProjectId?: string | null;
  __activeTaskId?: string | null;
  __activeMemoryPrincipal?: string | null;
};

@Injectable()
export class MemoryEngineTools {
  constructor(
    private readonly registry: ToolRegistryAdapter,
    private readonly access: MemoryEngineAccessService,
    private readonly engines: MemoryEngineStoreService,
    private readonly evolution: MemoryEngineEvolutionService,
  ) {}

  registerAll() {
    const scopeProperty = { type: 'string', enum: Object.values(MemoryStoreScopeType) };
    const definitions = [
      {
        name: 'memory_engine_read',
        readOnly: true,
        description: 'Read the active scoped memory engine or a draft. The server selects project and private owner.',
        properties: { draftId: { type: 'string' } },
        required: [],
      },
      {
        name: 'memory_engine_create_draft',
        readOnly: false,
        description: 'Create an owned customization of the active engine. It does not activate the draft.',
        properties: { document: z.toJSONSchema(MemoryEngineDocumentSchema) },
        required: [],
      },
      {
        name: 'memory_engine_update_draft',
        readOnly: false,
        description: 'Edit an engine draft with its observed revision. Editing invalidates previous evaluations.',
        properties: { draftId: { type: 'string' }, expectedRevision: { type: 'integer', minimum: 1 }, document: z.toJSONSchema(MemoryEngineDocumentSchema) },
        required: ['draftId', 'expectedRevision', 'document'],
      },
      {
        name: 'memory_engine_evaluate',
        readOnly: false,
        description: 'Evaluate an exact engine draft on the isolated runtime-owned acceptance suite; no real memories or domain operations are changed.',
        properties: { draftId: { type: 'string' } },
        required: ['draftId'],
      },
      {
        name: 'memory_engine_propose_activation',
        readOnly: false,
        description:
          'Submit a successfully evaluated draft to existing Harness Improvements. The existing manual or automatic approval policy applies. No activation bypass.',
        properties: { draftId: { type: 'string' }, title: { type: 'string', maxLength: 200 }, rationale: { type: 'string', maxLength: 4000 } },
        required: ['draftId'],
      },
    ];
    registerTools(
      this.registry,
      definitions.map((definition) => ({
        ...definition,
        group: WORKSPACE_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: { scopeType: scopeProperty, ...definition.properties },
          required: ['scopeType', ...definition.required],
          additionalProperties: false,
        },
        execute: async (input: EngineToolInput) => {
          if (!input.__activeMemoryPrincipal) throw new Error('Engine tools require captured execution identity');
          const auth = {
            scopeType: input.scopeType,
            projectId: input.__activeProjectId,
            taskId: input.__activeTaskId,
            expectedPrincipal: input.__activeMemoryPrincipal,
          };
          const target = await this.access.resolve(auth, definition.readOnly ? false : 'suggest');
          let result: unknown;
          switch (definition.name) {
            case 'memory_engine_read':
              result = input.draftId ? await this.engines.readDraft(target, input.draftId) : await this.engines.read(target);
              break;
            case 'memory_engine_create_draft':
              result = await this.engines.createDraft(target, {
                document: input.document,
                authorize: async () => {
                  await this.access.resolve(auth, 'suggest');
                },
              });
              break;
            case 'memory_engine_update_draft':
              result = await this.engines.updateDraft(target, {
                draftId: input.draftId!,
                expectedRevision: input.expectedRevision!,
                document: input.document!,
                authorize: async () => {
                  await this.access.resolve(auth, 'suggest');
                },
              });
              break;
            case 'memory_engine_evaluate':
              result = await this.evolution.evaluate(target, input.draftId!);
              break;
            case 'memory_engine_propose_activation':
              result = await this.evolution.proposeActivation(target, input.draftId!, { title: input.title, rationale: input.rationale, source: 'agent' });
              break;
          }
          await this.access.resolve(auth, definition.readOnly ? false : 'suggest');
          return result;
        },
      })),
    );
  }
}
