import { describe, expect, it } from 'bun:test';
import { parseQualityVerdict } from '@/server/modules/steps/domain/services/quality-gate-verdict.parser';

describe('parseQualityVerdict', () => {
  it('parses valid JSON with passed=true', () => {
    const result = parseQualityVerdict('{"passed": true, "feedback": "All good"}');
    expect(result).toEqual({ passed: true, feedback: 'All good' });
  });

  it('parses valid JSON with passed=false', () => {
    const result = parseQualityVerdict('{"passed": false, "feedback": "Missing section 3"}');
    expect(result).toEqual({ passed: false, feedback: 'Missing section 3' });
  });

  it('extracts JSON from markdown code fence', () => {
    const input = '```json\n{"passed": true, "feedback": "Looks great"}\n```';
    const result = parseQualityVerdict(input);
    expect(result).toEqual({ passed: true, feedback: 'Looks great' });
  });

  it('extracts JSON embedded in surrounding text', () => {
    const input = 'Here is my evaluation:\n{"passed": false, "feedback": "Too short"}\nEnd.';
    const result = parseQualityVerdict(input);
    expect(result).toEqual({ passed: false, feedback: 'Too short' });
  });

  it('returns failure verdict when JSON parse fails', () => {
    const result = parseQualityVerdict('This is not JSON at all');
    expect(result.passed).toBe(false);
    expect(result.feedback).toContain('parse');
  });

  it('returns failure verdict when passed field is missing', () => {
    const result = parseQualityVerdict('{"feedback": "no passed field"}');
    expect(result.passed).toBe(false);
  });

  it('returns failure verdict when feedback is empty', () => {
    const result = parseQualityVerdict('{"passed": true, "feedback": ""}');
    expect(result.passed).toBe(false);
    expect(result.feedback).toContain('empty');
  });
});
