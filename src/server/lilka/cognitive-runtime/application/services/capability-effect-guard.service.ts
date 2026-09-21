import { createHash } from 'node:crypto';
import Ajv from 'ajv';
import type { CapabilityProposal, CapabilityRef } from '../../domain/services/capability-proposal-builder.service';
import type { ArgumentSource, ResolvedArgument } from '../../domain/services/closed-argument-resolver.service';
import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';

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
    if (live.id !== input.proposal.capability.id) return { allowed: false, code: 'capability_identity_changed' };
    if (!live.authorized) return { allowed: false, code: 'capability_revoked' };
    if (live.schemaHash !== input.proposal.inputSchemaHash) return { allowed: false, code: 'capability_schema_changed' };
    if (live.effect !== input.proposal.effect) return { allowed: false, code: 'capability_effect_changed' };
    if (live.requiresConfirmation !== input.proposal.requiresConfirmation) return { allowed: false, code: 'capability_confirmation_changed' };

    const allowedSources = new Set(input.allowedArgumentSources);
    for (const [field, argument] of Object.entries(input.arguments)) {
      if (!allowedSources.has(argument.source)) return { allowed: false, code: 'argument_source_forbidden', field };
      if (argument.provenance.version !== live.schemaHash || !argument.validatedAgainst.startsWith(`${live.schemaHash}#/properties/`)) {
        return { allowed: false, code: 'argument_provenance_stale', field };
      }
    }

    const values = Object.fromEntries(Object.entries(input.arguments).map(([field, argument]) => [field, argument.value]));
    if (!this.ajv.compile(live.inputSchema)(values)) return { allowed: false, code: 'argument_schema_invalid' };
    if (
      live.requiresConfirmation &&
      (!input.confirmation?.confirmed || input.confirmation.proposalId !== input.proposal.id)
    ) {
      return { allowed: false, code: 'confirmation_required' };
    }

    const fingerprint = effectFingerprint(input.runId, input.proposal.capability, values);
    if (input.completedEffectFingerprints.has(fingerprint)) return { allowed: false, code: 'effect_already_completed', fingerprint };
    return { allowed: true, fingerprint };
  }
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
