import { describe, expect, test } from 'bun:test';
import { CapabilityEffectGuardService } from '@/server/lilka/cognitive-runtime/application/services/capability-effect-guard.service';
import type { CapabilityProposal } from '@/server/lilka/cognitive-runtime/domain/services/capability-proposal-builder.service';
import type { ResolvedArgument } from '@/server/lilka/cognitive-runtime/domain/services/closed-argument-resolver.service';

const proposal = (effect: CapabilityProposal['effect'] = 'read'): CapabilityProposal => ({
  id: 'proposal:registry:read',
  capability: { kind: 'tool', id: 'registry:read', transport: 'native-tool' },
  operation: 'read',
  description: 'Read data',
  inputSchemaHash: 'schema-v1',
  resolvedArguments: {},
  unresolvedSlots: [],
  effect,
  requiresConfirmation: effect === 'write',
  provenance: { stateVersion: 'state-v1', catalogKey: 'registry:read', schemaVersion: 'schema-v1', origin: 'registry' },
});

const argument = (value: unknown): ResolvedArgument => ({
  value,
  source: 'message_slot',
  provenance: { sourceId: 'query', version: 'schema-v1', evidence: ['exact query'] },
  validatedAgainst: 'schema-v1#/properties/query',
});

const authority = (effect: CapabilityProposal['effect'] = 'read') => ({
  resolve: async () => ({
    id: 'registry:read',
    authorized: true,
    schemaHash: 'schema-v1',
    inputSchema: { type: 'object', additionalProperties: false, required: ['query'], properties: { query: { type: 'string' } } },
    effect,
    requiresConfirmation: effect === 'write',
  }),
});

describe('CapabilityEffectGuardService', () => {
  test.each(['read', 'write', 'delegate', 'transition'] as const)('allows a live validated %s boundary', async (effect) => {
    const guard = new CapabilityEffectGuardService(authority(effect));
    const candidate = proposal(effect);
    const result = await guard.check({
      runId: 'run-1',
      proposal: candidate,
      arguments: { query: argument('tickets') },
      allowedArgumentSources: ['message_slot'],
      confirmation: effect === 'write' ? { confirmed: true, proposalId: candidate.id } : undefined,
      completedEffectFingerprints: new Set(),
    });

    expect(result).toEqual({ allowed: true, fingerprint: expect.stringMatching(/^[a-f0-9]{32}$/) });
  });

  test('blocks revoked and stale schema capabilities before execution', async () => {
    const revoked = new CapabilityEffectGuardService({ resolve: async () => ({ ...(await authority().resolve()), authorized: false }) });
    const schemaChanged = new CapabilityEffectGuardService({
      resolve: async () => ({ ...(await authority().resolve()), schemaHash: 'schema-v2' }),
    });
    const input = {
      runId: 'run-1',
      proposal: proposal(),
      arguments: { query: argument('tickets') },
      allowedArgumentSources: ['message_slot' as const],
      completedEffectFingerprints: new Set<string>(),
    };

    expect(await revoked.check(input)).toEqual({ allowed: false, code: 'capability_revoked' });
    expect(await schemaChanged.check(input)).toEqual({ allowed: false, code: 'capability_schema_changed' });
  });

  test('rechecks argument provenance, schema and confirmation policy', async () => {
    const guard = new CapabilityEffectGuardService(authority('write'));
    const write = proposal('write');

    expect(
      await guard.check({
        runId: 'run-1',
        proposal: write,
        arguments: { query: { ...argument(7), source: 'generative' } },
        allowedArgumentSources: ['message_slot'],
        completedEffectFingerprints: new Set(),
      }),
    ).toEqual({ allowed: false, code: 'argument_source_forbidden', field: 'query' });
    expect(
      await guard.check({
        runId: 'run-1',
        proposal: write,
        arguments: { query: argument(7) },
        allowedArgumentSources: ['message_slot'],
        completedEffectFingerprints: new Set(),
      }),
    ).toEqual({ allowed: false, code: 'argument_schema_invalid' });
    expect(
      await guard.check({
        runId: 'run-1',
        proposal: write,
        arguments: { query: argument('tickets') },
        allowedArgumentSources: ['message_slot'],
        completedEffectFingerprints: new Set(),
      }),
    ).toEqual({ allowed: false, code: 'confirmation_required' });
  });

  test('uses a stable fingerprint to prevent duplicate completed effects', async () => {
    const guard = new CapabilityEffectGuardService(authority());
    const input = {
      runId: 'run-1',
      proposal: proposal(),
      arguments: { query: argument('tickets') },
      allowedArgumentSources: ['message_slot' as const],
      completedEffectFingerprints: new Set<string>(),
    };
    const first = await guard.check(input);
    if (!first.allowed) throw new Error('Expected first effect to be allowed');
    input.completedEffectFingerprints.add(first.fingerprint);

    expect(await guard.check(input)).toEqual({ allowed: false, code: 'effect_already_completed', fingerprint: first.fingerprint });
  });
});
