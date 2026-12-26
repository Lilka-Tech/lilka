import { describe, expect, it } from 'bun:test';
import { CreateAgencySchema, UpdateAgencySchema } from '@/server/lilka/agencies/inbound/dtos/agency.dto';
import { CreateAgentSchema, UpdateAgentSchema } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import {
  assertUniqueResourceName,
  buildProjectScopedResourceName,
  isResourceNameTaken,
  normalizeResourceName,
  resolveUniqueResourceName,
} from '@/server/shared/domain/resource-name-uniqueness';

describe('resource-name-uniqueness', () => {
  it('normalizes names case-insensitively', () => {
    expect(normalizeResourceName('  Foo   Bar  ')).toBe('foo bar');
  });

  it('builds project-scoped names', () => {
    expect(buildProjectScopedResourceName('Meu Projeto', 'commit')).toBe('meu-projeto/commit');
  });

  it('returns the desired name when it is free', () => {
    expect(resolveUniqueResourceName('commit', [{ id: '1', name: 'other' }])).toBe('commit');
  });

  it('prefixes with project slug when the name collides', () => {
    const name = resolveUniqueResourceName('commit', [{ id: '1', name: 'commit' }], { projectName: 'Alpha' });
    expect(name).toBe('alpha/commit');
  });

  it('adds a numeric suffix when the scoped name also collides', () => {
    const name = resolveUniqueResourceName(
      'commit',
      [
        { id: '1', name: 'commit' },
        { id: '2', name: 'alpha/commit' },
      ],
      { projectName: 'Alpha' },
    );
    expect(name).toBe('alpha/commit-2');
  });

  it('detects taken names with normalization', () => {
    expect(isResourceNameTaken('Commit', [{ id: '1', name: 'commit' }])).toBe(true);
    expect(isResourceNameTaken('Commit', [{ id: '1', name: 'commit' }], '1')).toBe(false);
  });

  it('includes the conflicting resource id in the duplicate name ConflictException', () => {
    expect(() => assertUniqueResourceName('Agent', 'Reviewer', [{ id: 'agent-existing-42', name: 'reviewer' }])).toThrow(
      'Agent with name "Reviewer" already exists in this project (id: agent-existing-42)',
    );
  });
});

for (const name of ['', '   ', '\t\n', '\u00a0']) {
  it(`rejects a blank resource name before collision lookup: ${JSON.stringify(name)}`, () => {
    expect(() => assertUniqueResourceName('Agent', name, [])).toThrow('name must not be blank');
  });
}

it('rejects whitespace in resource input schemas while retaining omitted update names', () => {
  const id = 'c9e66b7a-b9eb-4c19-9e40-582e56ae5d0b';
  for (const schema of [UpdateAgentSchema, UpdateAgencySchema]) {
    expect(schema.safeParse({ id }).success).toBe(true);
    for (const name of ['', '  ', '\t\n', '\u00a0']) expect(schema.safeParse({ id, name }).success).toBe(false);
    expect(schema.parse({ id, name: '  Valid name  ' }).name).toBe('Valid name');
  }
  for (const schema of [CreateAgentSchema, CreateAgencySchema]) {
    for (const name of ['', '  ', '\t\n', '\u00a0']) expect(schema.safeParse({ name, description: 'Fixture' }).success).toBe(false);
  }
});
