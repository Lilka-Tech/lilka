import { describe, expect, it } from 'bun:test';
import { appendLiveProgressLine, toLiveProgressLine } from '@/client/lilka/features/console/views/AgenciesView/LiveProgress/LiveProgress.helpers';

describe('LiveProgress payload bounds', () => {
  it('bounds the complete metadata wrapper and keeps misaligned multibyte text valid', () => {
    const line = toLiveProgressLine({ id: 'large', type: 'tool-result', output: { value: '€'.repeat(100_000) } });
    expect(line).not.toBeNull();
    expect(new TextEncoder().encode(JSON.stringify(line?.metadata)).byteLength).toBeLessThanOrEqual(256 * 1024);
    expect(JSON.stringify(line?.metadata)).not.toContain('�');
    expect(line?.payload).toMatchObject({ truncated: true });
  });

  it('bounds a raw text field on a UTF-8 character boundary', () => {
    const line = toLiveProgressLine({ id: 'text', type: 'text-delta', text: `x${'€'.repeat(100_000)}` });
    const bounded = line ? appendLiveProgressLine([], line)[0] : null;
    expect(new TextEncoder().encode(bounded?.text ?? '').byteLength).toBeLessThanOrEqual(256 * 1024);
    expect(bounded?.text).not.toContain('�');
  });
});
