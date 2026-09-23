import { describe, expect, it } from 'bun:test';
import { TypeSafeChoiceCodec } from '@/server/lilka/messages/outbound/adapters/typesafe-choice.codec';

const codec = new TypeSafeChoiceCodec();
const candidates = [
  { id: 'tool:read-package', description: 'Read package.json' },
  { id: 'default:blocked', description: 'Use the configured blocked response' },
];

describe('TypeSafe choice codec', () => {
  it('uses one next_action choice contract on the first and later decision', () => {
    const first = codec.encodeNextAction({ user: 'Which NestJS version?' }, candidates, 'jev-latest');
    const later = codec.encodeNextAction(
      { user: 'Which NestJS version?', observations: [{ tool: 'read-package', result: '11.0.0' }] },
      candidates,
      'jev-latest',
    );
    expect(first.model).toBe('jev-latest');
    expect(first.questions).toEqual({
      next_action: {
        type: 'choice',
        instructions: 'Choose the next action that best serves the user request.',
        criteria: { 'tool:read-package': 'Read package.json', 'default:blocked': 'Use the configured blocked response' },
      },
    });
    expect(later.questions).toEqual(first.questions);
    expect(later.state).toEqual({ user: 'Which NestJS version?', observations: [{ tool: 'read-package', result: '11.0.0' }] });
    expect(JSON.stringify(later.questions)).not.toMatch(/score|generate/i);
  });

  it('decodes only an offered action ID', () => {
    expect(codec.decodeNextAction({ answers: { next_action: { type: 'choice', choice: 'tool:read-package', confidence: 0.7 } } }, candidates)).toEqual({
      id: 'tool:read-package',
      confidence: 0.7,
    });
    expect(() => codec.decodeNextAction({ answers: { next_action: { type: 'choice', choice: 'tool:delete-files' } } }, candidates)).toThrow(
      'Choice answer was not offered',
    );
    expect(() => codec.decodeNextAction({ answers: { next_action: { type: 'score', choice: 'tool:read-package' } } }, candidates)).toThrow(
      'Choice answer was not offered',
    );
  });

  it('validates typed target and argument selections against their offered values', () => {
    const targets = [{ id: 'file:package', description: 'package.json' }];
    const request = codec.encodeFollowUpChoice({ action: 'read' }, 'target', targets, 'jev-latest');
    expect(request.questions.target?.criteria).toEqual({ 'file:package': 'package.json' });
    expect(codec.decodeFollowUpChoice({ answers: { target: { type: 'choice', choice: 'file:package' } } }, 'target', targets).id).toBe('file:package');
    const values = [{ id: 'value:deps', description: 'dependencies' }];
    expect(codec.encodeFollowUpChoice({ action: 'read' }, 'argument', values, 'jev-latest', 'section').questions['argument:section']?.type).toBe('choice');
    expect(() =>
      codec.decodeFollowUpChoice({ answers: { 'argument:section': { type: 'choice', choice: 'value:scripts' } } }, 'argument', values, 'section'),
    ).toThrow('Choice answer was not offered');
  });

  it('rejects malformed candidates before a request can be sent', () => {
    expect(() => codec.encodeNextAction({}, [], 'jev-latest')).toThrow('Choice candidates must contain 1 to 255 entries');
    expect(() => codec.encodeNextAction({}, [candidates[0]!, candidates[0]!], 'jev-latest')).toThrow('Duplicate choice candidate ID');
    expect(() => codec.encodeFollowUpChoice({}, 'argument', candidates, 'jev-latest', '')).toThrow('Argument name is required');
  });
});
