import { createHash } from 'node:crypto';
import Ajv from 'ajv';
import { z } from 'zod';
import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';

export type ArgumentSource =
  | { kind: 'constant'; value: unknown }
  | { kind: 'schema_default' }
  | { kind: 'authenticated_identity'; claim: string }
  | { kind: 'active_project'; field: string }
  | { kind: 'workspace_context'; field: string }
  | { kind: 'message_slot'; slot: string; validator: string }
  | { kind: 'finite_choice'; candidateIds: string[]; selectedId: string }
  | { kind: 'prior_result'; observationId: string; jsonPath: string }
  | { kind: 'user_input'; schema: ToolParametersSchema }
  | { kind: 'generative'; operation: 'reasoning' | 'generation' | 'coding' };

export const ArgumentSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('constant'), value: z.unknown() }),
  z.object({ kind: z.literal('schema_default') }),
  z.object({ kind: z.literal('authenticated_identity'), claim: z.string() }),
  z.object({ kind: z.literal('active_project'), field: z.string() }),
  z.object({ kind: z.literal('workspace_context'), field: z.string() }),
  z.object({ kind: z.literal('message_slot'), slot: z.string(), validator: z.string() }),
  z.object({ kind: z.literal('finite_choice'), candidateIds: z.array(z.string()), selectedId: z.string() }),
  z.object({ kind: z.literal('prior_result'), observationId: z.string(), jsonPath: z.string() }),
  z.object({ kind: z.literal('user_input'), schema: z.record(z.string(), z.unknown()) }),
  z.object({ kind: z.literal('generative'), operation: z.enum(['reasoning', 'generation', 'coding']) }),
]);

export type ResolvedArgument = {
  value: unknown;
  source: ArgumentSource['kind'];
  provenance: { sourceId: string; version?: string; evidence?: string[] };
  validatedAgainst: string;
};

export type ArgumentResolutionInput = {
  schema: ToolParametersSchema;
  schemaVersion?: string;
  system1Only: boolean;
  bindings: Record<string, ArgumentSource>;
  context: {
    authenticatedIdentity?: Record<string, unknown>;
    activeProject?: Record<string, unknown>;
    workspaceContext?: Record<string, unknown>;
    messageSlots?: Record<string, { value: unknown; evidence?: string }>;
    priorResults?: Record<string, unknown>;
    userInput?: Record<string, unknown>;
  };
};

export type ArgumentResolution = {
  resolvedArguments: Record<string, ResolvedArgument>;
  inputRequests: Array<{ name: string; required: boolean; schema: ToolParametersSchema; reason: 'required_argument_unresolved' }>;
  errors: Array<{ field: string; code: string; message: string }>;
};

type ResolutionValue = { found: true; value: unknown; sourceId: string; evidence?: string[] } | { found: false; code: string; message: string };

export class ClosedArgumentResolverService {
  private readonly ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });

  resolve(input: ArgumentResolutionInput): ArgumentResolution {
    const properties = (input.schema.properties ?? {}) as Record<string, ToolParametersSchema>;
    const required = new Set(Array.isArray(input.schema.required) ? input.schema.required.filter((name): name is string => typeof name === 'string') : []);
    const schemaVersion = input.schemaVersion ?? hash(input.schema);
    const resolvedArguments: Record<string, ResolvedArgument> = {};
    const inputRequests: ArgumentResolution['inputRequests'] = [];
    const errors: ArgumentResolution['errors'] = [];

    for (const [name, propertySchema] of Object.entries(properties)) {
      this.resolveField(input, { name, propertySchema, required: required.has(name), schemaVersion }, { resolvedArguments, inputRequests, errors });
    }

    for (const name of Object.keys(input.context.userInput ?? {}).sort()) {
      if (!(name in properties)) errors.push({ field: name, code: 'surplus_user_input', message: 'User input field is not declared by the capability schema' });
    }

    return { resolvedArguments, inputRequests, errors };
  }

  private resolveField(
    input: ArgumentResolutionInput,
    field: { name: string; propertySchema: ToolParametersSchema; required: boolean; schemaVersion: string },
    output: ArgumentResolution,
  ): void {
    const binding = input.bindings[field.name];
    if (!binding) {
      if (field.required) output.inputRequests.push({ name: field.name, required: true, schema: field.propertySchema, reason: 'required_argument_unresolved' });
      return;
    }
    if (binding.kind === 'generative' && input.system1Only) {
      output.errors.push({ field: field.name, code: 'generative_source_forbidden', message: 'Generative argument sources are forbidden for System 1 Only' });
      return;
    }
    const resolution = this.resolveBinding(field.name, binding, field.propertySchema, input.context);
    if (!resolution.found) {
      output.errors.push({ field: field.name, code: resolution.code, message: resolution.message });
      return;
    }
    const validate = this.ajv.compile(field.propertySchema);
    if (!validate(resolution.value)) {
      output.errors.push({ field: field.name, code: 'schema_validation_failed', message: this.ajv.errorsText(validate.errors) });
      return;
    }
    output.resolvedArguments[field.name] = resolvedArgument(binding.kind, resolution, field.schemaVersion, field.name);
  }

  private resolveBinding(
    name: string,
    binding: ArgumentSource,
    propertySchema: ToolParametersSchema,
    context: ArgumentResolutionInput['context'],
  ): ResolutionValue {
    return (
      this.resolveTrustedBinding(binding, context) ??
      resolveDeclaredBinding(name, binding, propertySchema) ??
      resolveObservedBinding(name, binding, context) ?? {
        found: false,
        code: 'generative_source_unavailable',
        message: 'Generative resolution belongs to the generative executor',
      }
    );
  }

  private resolveTrustedBinding(binding: ArgumentSource, context: ArgumentResolutionInput['context']): ResolutionValue | null {
    if (binding.kind === 'authenticated_identity')
      return this.fromRecord(context.authenticatedIdentity, binding.claim, 'identity_claim_missing', `identity:${binding.claim}`);
    if (binding.kind === 'active_project')
      return this.fromRecord(context.activeProject, binding.field, 'active_project_field_missing', `project:${binding.field}`);
    if (binding.kind === 'workspace_context')
      return this.fromRecord(context.workspaceContext, binding.field, 'workspace_field_missing', `workspace:${binding.field}`);
    return null;
  }

  private fromRecord(record: Record<string, unknown> | undefined, field: string, code: string, sourceId: string): ResolutionValue {
    return Object.hasOwn(record ?? {}, field)
      ? { found: true, value: record?.[field], sourceId }
      : { found: false, code, message: `Trusted context does not contain ${field}` };
  }
}

function resolveDeclaredBinding(name: string, binding: ArgumentSource, propertySchema: ToolParametersSchema): ResolutionValue | null {
  if (binding.kind === 'constant') return { found: true, value: binding.value, sourceId: `constant:${name}` };
  if (binding.kind === 'schema_default')
    return propertySchema.default === undefined
      ? { found: false, code: 'schema_default_missing', message: 'Capability schema does not declare a default value' }
      : { found: true, value: propertySchema.default, sourceId: `schema:${name}:default` };
  if (binding.kind !== 'finite_choice') return null;
  return binding.candidateIds.includes(binding.selectedId)
    ? { found: true, value: binding.selectedId, sourceId: `candidate:${binding.selectedId}` }
    : { found: false, code: 'finite_choice_unknown', message: 'Selected value is not an authorized finite candidate' };
}

function resolveObservedBinding(name: string, binding: ArgumentSource, context: ArgumentResolutionInput['context']): ResolutionValue | null {
  return resolveMessageSlot(binding, context) ?? resolvePriorResult(binding, context) ?? resolveUserInput(name, binding, context);
}

function resolveMessageSlot(binding: ArgumentSource, context: ArgumentResolutionInput['context']): ResolutionValue | null {
  if (binding.kind !== 'message_slot') return null;
  const slot = context.messageSlots?.[binding.slot];
  return slot
    ? { found: true, value: slot.value, sourceId: binding.slot, evidence: [...(slot.evidence ? [slot.evidence] : []), `validator:${binding.validator}`] }
    : { found: false, code: 'message_slot_missing', message: 'Validated message slot is unavailable' };
}

function resolvePriorResult(binding: ArgumentSource, context: ArgumentResolutionInput['context']): ResolutionValue | null {
  if (binding.kind !== 'prior_result') return null;
  const value = readJsonPath(context.priorResults?.[binding.observationId], binding.jsonPath);
  return value.found
    ? { found: true, value: value.value, sourceId: binding.observationId, evidence: [`jsonPath:${binding.jsonPath}`] }
    : { found: false, code: 'prior_result_path_missing', message: 'Prior observation does not contain the requested path' };
}

function resolveUserInput(name: string, binding: ArgumentSource, context: ArgumentResolutionInput['context']): ResolutionValue | null {
  if (binding.kind !== 'user_input') return null;
  return Object.hasOwn(context.userInput ?? {}, name)
    ? { found: true, value: context.userInput?.[name], sourceId: `user_input:${name}` }
    : { found: false, code: 'user_input_missing', message: 'Required user input has not been supplied' };
}

function resolvedArgument(
  source: ArgumentSource['kind'],
  resolution: Extract<ResolutionValue, { found: true }>,
  schemaVersion: string,
  name: string,
): ResolvedArgument {
  return {
    value: resolution.value,
    source,
    provenance: { sourceId: resolution.sourceId, version: schemaVersion, ...(resolution.evidence?.length ? { evidence: resolution.evidence } : {}) },
    validatedAgainst: `${schemaVersion}#/properties/${name}`,
  };
}

function readJsonPath(value: unknown, path: string): { found: true; value: unknown } | { found: false } {
  if (!/^\$(?:\.[A-Za-z0-9_-]+|\[\d+\])*$/.test(path)) return { found: false };
  const segments =
    path
      .slice(1)
      .match(/\.[A-Za-z0-9_-]+|\[\d+\]/g)
      ?.map((segment) => (segment.startsWith('.') ? segment.slice(1) : Number(segment.slice(1, -1)))) ?? [];
  let current = value;
  for (const segment of segments) {
    if (current === null || typeof current !== 'object' || !Object.hasOwn(current, segment)) return { found: false };
    current = (current as Record<string | number, unknown>)[segment];
  }
  return current === undefined ? { found: false } : { found: true, value: current };
}

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
}
