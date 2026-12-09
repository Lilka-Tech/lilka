import { describe, expect, it } from 'bun:test';
import { classifyCandidateFact } from '@/server/lilka/messages/domain/services/dotagents-memory-hook-runtime.service';

const fact = (text: string) => ({ time: '10:00:00', text });

describe('classifyCandidateFact', () => {
  it('maps a preference candidate to behavior', () => {
    expect(classifyCandidateFact(fact('candidate:preference create :: Use bun :: The repo standardizes on bun'))).toEqual({
      classification: 'behavior',
      content: 'Use bun: The repo standardizes on bun',
    });
  });

  it('maps a procedure candidate to a skill', () => {
    expect(classifyCandidateFact(fact('candidate:procedure update :: Deploy flow :: Always validate first'))).toEqual({
      classification: 'skill',
      target: 'Deploy flow',
      content: 'Deploy flow: Always validate first',
    });
  });

  it('maps a decision to a domain event', () => {
    expect(classifyCandidateFact(fact('candidate:decision create :: Auth model :: Tokens rotate'))).toEqual({
      classification: 'domain',
      target: 'Auth model',
      event: 'decision',
      content: 'Auth model: Tokens rotate',
    });
  });

  it('discards and leaves unknown lines pending', () => {
    expect(classifyCandidateFact(fact('candidate:context discard :: Noise :: Irrelevant'))).toEqual({ classification: 'discard' });
    expect(classifyCandidateFact(fact('free-form fact without candidate metadata'))).toBeNull();
  });
});
