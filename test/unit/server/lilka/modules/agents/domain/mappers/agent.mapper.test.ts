import { describe, expect, it } from 'bun:test';
import { AgentFormatter } from '@/server/lilka/agents/inbound/formatters/agent.formatter';

const mapper = new AgentFormatter();

describe('AgentFormatter.toAgentResponse', () => {
  it('derives inputModalities from model', () => {
    const entity = {
      id: 'agent-1',
      name: 'Test Agent',
      model: { inputModalities: ['text', 'image'], outputModalities: ['text'] },
    } as any;

    const dto = mapper.toAgentResponse(entity);
    expect(dto.inputModalities).toEqual(['text', 'image']);
    expect(dto.outputModalities).toEqual(['text']);
  });

  it('returns null modalities when model has no capabilities', () => {
    const entity = {
      id: 'agent-1',
      name: 'Test Agent',
      model: { inputModalities: undefined, outputModalities: undefined },
    } as any;

    const dto = mapper.toAgentResponse(entity);
    expect(dto.inputModalities).toBeNull();
    expect(dto.outputModalities).toBeNull();
  });

  it('returns null modalities when model is undefined', () => {
    const entity = {
      id: 'agent-1',
      name: 'Test Agent',
      model: undefined,
    } as any;

    const dto = mapper.toAgentResponse(entity);
    expect(dto.inputModalities).toBeNull();
    expect(dto.outputModalities).toBeNull();
  });
});

describe('AgentFormatter.toAgentListResponse', () => {
  it('maps a list of entities', () => {
    const entities = [
      { id: 'a1', name: 'A1', model: { inputModalities: ['text'], outputModalities: ['text'] } },
      { id: 'a2', name: 'A2', model: undefined },
    ] as any[];

    const dtos = mapper.toAgentListResponse(entities);
    expect(dtos).toHaveLength(2);
    expect(dtos[0].inputModalities).toEqual(['text']);
    expect(dtos[1].inputModalities).toBeNull();
  });
});
