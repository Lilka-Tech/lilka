import { describe, expect, it, mock } from 'bun:test';
import { normalizeAgentIoProfile } from '@/server/lilka/agents/domain/services/agent-io-profile.policy';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentResponseSchema, CreateAgentSchema, toAgentResponse, UpdateAgentSchema } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { createPinoLoggerMock } from '../../../../../../utils/logger.mock';

const id = '00000000-0000-4000-8000-000000000001';
const profile = {
  version: 1,
  outputContract: { id: 'context-compression', version: 1 },
  response: {
    source: { kind: 'tool.result', toolRef: 'context-compress-http', match: 'same-run-and-input-digest', ambiguity: 'reject' },
    decode: 'json',
    data: { op: 'object', fields: { summary: { op: 'path', path: '/results/compressed_prompt' } } },
  },
  integrationRequirements: [{ kind: 'tool', ref: 'context-compress-http' }],
};

describe('agent ioProfile policy', () => {
  it('keeps undefined/null semantics and returns the parsed profile', () => {
    expect(normalizeAgentIoProfile(undefined)).toBeUndefined();
    expect(normalizeAgentIoProfile(null)).toBeNull();
    expect(normalizeAgentIoProfile(profile)).toEqual(profile as never);
  });

  it('rejects invalid profiles with a field path and no raw cause', () => {
    try {
      normalizeAgentIoProfile({ version: 1, response: { source: { kind: 'tool.result' }, data: { op: 'literal', value: 1 } } });
      throw new Error('expected failure');
    } catch (error) {
      const body = (error as { getResponse(): Record<string, unknown> }).getResponse();
      expect(body).toMatchObject({ code: 'AGENT_IO_PROFILE_INVALID', path: 'ioProfile.response.source.toolRef' });
      expect(JSON.stringify(body)).not.toContain('RESPONSE_SOURCE');
    }
  });

  it('rejects literal credentials embedded in the profile', () => {
    for (const secret of ['Bearer abcdefghijklmnopqrstuvwxyz012345', 'sk-abcdefghijklmnopqrstuvwxyz']) {
      expect(() =>
        normalizeAgentIoProfile({ version: 1, response: { source: { kind: 'assistant.content' }, data: { op: 'literal', value: secret } } }),
      ).toThrow('Agent ioProfile must reference credentials by binding');
    }
    expect(() => normalizeAgentIoProfile({ version: 1, inputSchema: { description: 'Bearer abcdefghijklmnopqrstuvwxyz012345' } })).toThrow();
  });
});

describe('agent ioProfile DTOs', () => {
  it('is optional on create and patch, nullable on update, and round-trips through the response', () => {
    expect(CreateAgentSchema.parse({ name: 'Legacy' }).ioProfile).toBeUndefined();
    expect(CreateAgentSchema.parse({ name: 'Specialized', ioProfile: profile }).ioProfile).toEqual(profile as never);
    expect(UpdateAgentSchema.parse({ id }).ioProfile).toBeUndefined();
    expect(UpdateAgentSchema.parse({ id, ioProfile: null }).ioProfile).toBeNull();
    expect(UpdateAgentSchema.safeParse({ id, ioProfile: { version: 1, extra: true } }).success).toBe(false);
    expect(CreateAgentSchema.safeParse({ name: 'Bad', ioProfile: { version: 0 } }).success).toBe(false);
    expect(AgentResponseSchema.shape.ioProfile.parse(profile)).toEqual(profile as never);
    expect(AgentResponseSchema.shape.ioProfile.parse(null)).toBeNull();
  });

  it('maps the entity profile to the response and defaults legacy agents to null', () => {
    expect(toAgentResponse({ id, name: 'A', ioProfile: profile } as never).ioProfile).toEqual(profile as never);
    expect(toAgentResponse({ id, name: 'A' } as never).ioProfile).toBeNull();
  });
});

describe('agent ioProfile use-cases', () => {
  const permissions = { assertSelectable: async () => undefined } as any;

  it('create persists a validated profile, omits it for legacy agents and rejects invalid ones before writing', async () => {
    const createAgent = mock(async (data: any) => ({ id: 'agent-1', ...data }));
    const repository = {
      findAllAgents: async () => [],
      findByProjectId: async () => [],
      createAgent,
      findAgentById: async () => ({ id: 'agent-1' }),
      deleteAgent: async () => undefined,
    } as any;
    const useCase = new CreateAgentUseCase(createPinoLoggerMock() as any, repository, permissions);

    expect((await useCase.execute({ name: 'Specialized', ioProfile: profile } as any)).ioProfile).toEqual(profile as never);
    expect('ioProfile' in createAgent.mock.calls[0]![0]).toBe(true);
    await useCase.execute({ name: 'Legacy' } as any);
    expect('ioProfile' in createAgent.mock.calls[1]![0]).toBe(false);
    await expect(useCase.execute({ name: 'Invalid', ioProfile: { version: 1, nope: 1 } } as any)).rejects.toThrow('Agent ioProfile is invalid');
    expect(createAgent).toHaveBeenCalledTimes(2);
  });

  it('update sets, clears and leaves the profile untouched, and rejects invalid ones before writing', async () => {
    const current = { id: 'agent-1', name: 'A', type: 'internal', ioProfile: profile };
    const updateAgent = mock(async (_id: string, data: any) => ({ ...current, ...data }));
    const repository = { findAllAgents: async () => [current], findByProjectId: async () => [current], findAgentById: async () => current, updateAgent } as any;
    const useCase = new UpdateAgentUseCase(createPinoLoggerMock() as any, repository, permissions);

    await useCase.execute('agent-1' as any, { description: 'unrelated' } as any);
    expect('ioProfile' in updateAgent.mock.calls[0]![1]).toBe(false);
    expect((await useCase.execute('agent-1' as any, { ioProfile: null } as any)).ioProfile).toBeNull();
    const next = { ...profile, outputContract: { id: 'document-summary', version: 1 } };
    expect((await useCase.execute('agent-1' as any, { ioProfile: next } as any)).ioProfile).toEqual(next as never);
    await expect(useCase.execute('agent-1' as any, { ioProfile: { version: 'x' } } as any)).rejects.toThrow('Agent ioProfile is invalid');
    expect(updateAgent).toHaveBeenCalledTimes(3);
  });
});
