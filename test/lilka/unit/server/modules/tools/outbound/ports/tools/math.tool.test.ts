import { describe, expect, it } from 'bun:test';
import { MathTools } from '@/server/modules/lilka/tools/outbound/seed/tools/general-tools/math.tool';

describe('MathTools', () => {
  it('has calculate tool', () => {
    expect(MathTools.calculate).toBeDefined();
    expect(MathTools.calculate.name).toBe('calculate');
  });

  it('evaluates expressions', async () => {
    const result = await MathTools.calculate.execute!({ expression: '2 + 3' });
    expect(result).toBe('5');
  });

  it('returns error for invalid expressions', async () => {
    const result = await MathTools.calculate.execute!({ expression: 'invalid(' });
    expect(result).toContain('Error');
  });
});
