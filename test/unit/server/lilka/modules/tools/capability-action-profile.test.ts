import { expect, it } from 'bun:test';
import { capabilityActionProfile } from '@/server/lilka/tools/application/services/capability-catalog.service';

it('describes provider-specific materialization and leaves contextual arguments to the live surface', () => {
  expect(capabilityActionProfile({ name: 'file_read', origin: 'registry' })).toMatchObject({
    provider: 'filesystem',
    mode: 'choice',
    generatedFields: [],
    discovery: 'required',
  });
  expect(capabilityActionProfile({ name: 'file_write', origin: 'registry' })).toMatchObject({
    provider: 'filesystem',
    mode: 'choice+generate',
    generatedFields: ['content'],
    systemOne: 'unavailable',
  });
  expect(capabilityActionProfile({ name: 'github.open-pr', origin: 'mcp', parametersSchema: { properties: { number: { type: 'number' } } } })).toMatchObject({
    provider: 'mcp',
    mode: 'contextual',
    generatedFields: ['number'],
    systemOne: 'context_dependent',
  });
  expect(capabilityActionProfile({ name: 'search_skills', origin: 'skill-runtime' })).toMatchObject({ provider: 'skills', mode: 'choice' });
  expect(
    capabilityActionProfile({
      name: 'switch_environment',
      origin: 'registry',
      parametersSchema: { properties: { environment: { enum: ['test', 'staging'] } } },
    }),
  ).toMatchObject({ provider: 'tools', mode: 'choice', generatedFields: [] });
});
