import { v5 as uuidV5, validate as validUuid } from 'uuid';
import { z } from 'zod';
import {
  COGNITIVE_OPERATIONS,
  type CognitiveEngineRef,
  CognitiveEngineRefSchema,
  type CognitivePolicy,
  CognitivePolicySchema,
  CognitiveRouteSchema,
} from '@/server/shared/types/cognitive-policy';
import { parseHarnessRef } from '../helpers/harness-ref.helper';
import { UuidSchema } from '../zod/uuid.schema';

export const COGNITIVE_REF_TYPES = { model: 'model', acp: 'acp-provider', decision: 'decision-model' } as const;

const PortableCognitiveEngineSchema = CognitiveEngineRefSchema.extend({ ref: z.string().min(1).max(512) }).superRefine((engine, context) => {
  try {
    if (parseHarnessRef(engine.ref).type !== COGNITIVE_REF_TYPES[engine.kind]) throw new Error('Engine reference kind mismatch');
  } catch {
    context.addIssue({ code: 'custom', path: ['ref'], message: `Invalid ${engine.kind} engine reference` });
  }
});
export type PortableCognitiveEngine = z.infer<typeof PortableCognitiveEngineSchema>;
const EnginesSchema = z.array(PortableCognitiveEngineSchema).superRefine((engines, context) => {
  if (new Set(engines.map((engine) => `${engine.kind}:${engine.id}`)).size !== engines.length)
    context.addIssue({ code: 'custom', message: 'Duplicate cognitive engine identity' });
});

export const PortableCognitivePolicySchema = CognitivePolicySchema.safeExtend({
  routes: z.partialRecord(z.enum(COGNITIVE_OPERATIONS), CognitiveRouteSchema.safeExtend({ engines: EnginesSchema })).default({}),
  deniedEngines: EnginesSchema.default([]),
}).superRefine((policy, context) => {
  const identities = new Map<string, string>();
  const references = new Map<string, string>();
  for (const engine of portableCognitiveEngines(policy)) {
    const identity = `${engine.kind}:${engine.id}`;
    if ((identities.has(identity) && identities.get(identity) !== engine.ref) || (references.has(engine.ref) && references.get(engine.ref) !== identity))
      context.addIssue({ code: 'custom', message: `Conflicting cognitive engine reference: ${engine.ref}` });
    identities.set(identity, engine.ref);
    references.set(engine.ref, identity);
  }
});
export type PortableCognitivePolicy = z.infer<typeof PortableCognitivePolicySchema>;

export function cognitivePolicyEngines(policy?: CognitivePolicy | null): CognitiveEngineRef[] {
  return [...Object.values(policy?.routes ?? {}).flatMap((route) => route?.engines ?? []), ...(policy?.deniedEngines ?? [])];
}
export function portableCognitiveEngines(policy?: PortableCognitivePolicy | null): PortableCognitiveEngine[] {
  return [...Object.values(policy?.routes ?? {}).flatMap((route) => route?.engines ?? []), ...(policy?.deniedEngines ?? [])];
}

export function serializeCognitivePolicy(policy: CognitivePolicy, reference: (engine: CognitiveEngineRef) => string): PortableCognitivePolicy {
  const addReference = (engine: CognitiveEngineRef) => ({ ...engine, ref: reference(engine) });
  return canonicalizePortableCognitivePolicy(
    PortableCognitivePolicySchema.parse({
      ...policy,
      routes: Object.fromEntries(
        Object.entries(policy.routes).map(([operation, route]) => [operation, { ...route, engines: route.engines.map(addReference) }]),
      ),
      deniedEngines: policy.deniedEngines.map(addReference),
    }),
  );
}

/** Preserve the legacy UUID field while making it an identity of the shared
 * reference. Import always resolves ref to the receiving installation's ID. */
export function portableBackendId(ref: string) {
  const id = parseHarnessRef(ref).id;
  return UuidSchema.parse(validUuid(id) ? id.toLocaleLowerCase() : uuidV5(ref, uuidV5.URL));
}

export function canonicalizePortableCognitivePolicy(value: PortableCognitivePolicy): PortableCognitivePolicy {
  // Validate aliases before normalization so collapsing two source identities
  // into one reference cannot bypass the transport's integrity checks.
  const policy = PortableCognitivePolicySchema.parse(value);
  const normalize = (engine: PortableCognitiveEngine) => ({ ...engine, id: portableBackendId(engine.ref) });
  return PortableCognitivePolicySchema.parse({
    ...policy,
    routes: Object.fromEntries(Object.entries(policy.routes).map(([operation, route]) => [operation, { ...route, engines: route.engines.map(normalize) }])),
    deniedEngines: policy.deniedEngines.map(normalize),
  });
}

export function resolvePortableCognitivePolicy(policy: PortableCognitivePolicy, resolve: (engine: PortableCognitiveEngine) => string): CognitivePolicy {
  const resolved = new Map<string, string>();
  const owners = new Map<string, string>();
  const remap = (engine: PortableCognitiveEngine) => {
    const id = resolved.get(engine.ref) ?? resolve(engine);
    const identity = `${engine.kind}:${id}`;
    if (owners.has(identity) && owners.get(identity) !== engine.ref) throw new Error(`Distinct cognitive engines cannot share a local identity: ${engine.ref}`);
    resolved.set(engine.ref, id);
    owners.set(identity, engine.ref);
    return { kind: engine.kind, id };
  };
  return CognitivePolicySchema.parse({
    ...policy,
    routes: Object.fromEntries(Object.entries(policy.routes).map(([operation, route]) => [operation, { ...route, engines: route.engines.map(remap) }])),
    deniedEngines: policy.deniedEngines.map(remap),
  });
}
