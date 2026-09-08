import { expect, it } from 'bun:test';
import { curationCoverageInstructions } from '@/server/lilka/memories/domain/services/curation-coverage-instructions';

it('does not describe structured sources as missing accessibility capture', () => {
  for (const kind of ['conversation', 'execution', 'chronicle'] as const) {
    const instructions = curationCoverageInstructions([{ kind }]);
    expect(instructions).toContain('structured sources, not screen captures');
    expect(instructions).not.toContain('accessibilityAvailable=false');
    expect(instructions).toContain('not evidence of a capture failure or proof of completeness');
  }
});

it('limits capture flags to history evidence in mixed batches', () => {
  const instructions = curationCoverageInstructions([{ kind: 'computer-history' }, { kind: 'conversation' }]);
  expect(instructions).toContain('For computer-history sources only');
  expect(instructions).toContain('accessibilityAvailable=false');
  expect(instructions).toContain('accessibilityTextLimitReached=true');
  expect(instructions).toContain('Missing coverage flags on legacy computer-history evidence do not prove completeness');
  expect(instructions).toContain('Do not invent accessibility or screenshot availability flags');
});
