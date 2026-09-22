import { createHash } from 'node:crypto';
import Ajv from 'ajv';
import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';
import type { CapabilityProposal, CapabilityRef } from '../../domain/services/capability-proposal-builder.service';
import type { ArgumentSource, ResolvedArgument } from '../../domain/services/closed-argument-resolver.service';

export type LiveCapability = {
  id: string;
  authorized: boolean;
  schemaHash: string;
  inputSchema: ToolParametersSchema;
  effect: CapabilityProposal['effect'];
  requiresConfirmation: boolean;
};

export interface LiveCapabilityAuthority {
  resolve(ref: CapabilityRef): Promise<LiveCapability | null>;
}

export type CapabilityEffectGuardInput = {
  runId: string;
  proposal: CapabilityProposal;
  arguments: Record<string, ResolvedArgument>;
  allowedArgumentSources: Array<ArgumentSource['kind']>;
  confirmation?: { confirmed: boolean; proposalId: string };
  completedEffectFingerprints: ReadonlySet<string>;
};

export type CapabilityEffectGuardResult =
  | { allowed: true; fingerprint: string }
  | {
      allowed: false;
      code:
        | 'capability_missing'
        | 'capability_identity_changed'
        | 'capability_revoked'
        | 'capability_schema_changed'
        | 'capability_effect_changed'
        | 'capability_confirmation_changed'
        | 'argument_source_forbidden'
        | 'argument_provenance_stale'
        | 'argument_schema_invalid'
        | 'confirmation_required'
        | 'effect_already_completed';
      field?: string;
      fingerprint?: string;
    };

export class CapabilityEffectGuardService {
  private readonly ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });

  constructor(private readonly authority: LiveCapabilityAuthority) {}

  async check(input: CapabilityEffectGuardInput): Promise<CapabilityEffectGuardResult> {
    const live = await this.authority.resolve(input.proposal.capability);
    if (!live) return { allowed: false, code: 'capability_missing' };
    const capabilityFailure = validateLiveCapability(live, input.proposal);
    if (capabilityFailure) return capabilityFailure;
    const argumentFailure = validateArguments(input, live.schemaHash);
    if (argumentFailure) return argumentFailure;
    const values = Object.fromEntries(Object.entries(input.arguments).map(([field, argument]) => [field, argument.value]));
    return validateEffectExecution(input, live, values, this.ajv);
  }
}

function validateEffectExecution(
  input: CapabilityEffectGuardInput,
  live: LiveCapability,
  values: Record<string, unknown>,
  ajv: Ajv,
): CapabilityEffectGuardResult {
  if (!ajv.compile(live.inputSchema)(values)) return { allowed: false, code: 'argument_schema_invalid' };
  if (live.requiresConfirmation && (!input.confirmation?.confirmed || input.confirmation.proposalId !== input.proposal.id))
    return { allowed: false, code: 'confirmation_required' };
  const fingerprint = effectFingerprint(input.runId, input.proposal.capability, values);
  return input.completedEffectFingerprints.has(fingerprint)
    ? { allowed: false, code: 'effect_already_completed', fingerprint }
    : { allowed: true, fingerprint };
}

function validateLiveCapability(
  live: LiveCapability,
  proposal: CapabilityProposal,
): Extract<CapabilityEffectGuardResult, { allowed: false }> | null {
  if (live.id !== proposal.capability.id) return { allowed: false, code: 'capability_identity_changed' };
  if (!live.authorized) return { allowed: false, code: 'capability_revoked' };
  if (live.schemaHash !== proposal.inputSchemaHash) return { allowed: false, code: 'capability_schema_changed' };
  if (live.effect !== proposal.effect) return { allowed: false, code: 'capability_effect_changed' };
  if (live.requiresConfirmation !== proposal.requiresConfirmation) return { allowed: false, code: 'capability_confirmation_changed' };
  return null;
}

function validateArguments(
  input: CapabilityEffectGuardInput,
  schemaHash: string,
): Extract<CapabilityEffectGuardResult, { allowed: false }> | null {
  const allowedSources = new Set(input.allowedArgumentSources);
  for (const [field, argument] of Object.entries(input.arguments)) {
    if (!allowedSources.has(argument.source)) return { allowed: false, code: 'argument_source_forbidden', field };
    if (argument.provenance.version !== schemaHash || !argument.validatedAgainst.startsWith(`${schemaHash}#/properties/`))
      return { allowed: false, code: 'argument_provenance_stale', field };
  }
  return null;
}

function effectFingerprint(runId: string, capability: CapabilityRef, values: Record<string, unknown>): string {
  return createHash('sha256').update(canonicalJson({ runId, capability, values })).digest('hex').slice(0, 32);
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
}
