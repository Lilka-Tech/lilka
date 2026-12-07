import { expect, test } from 'bun:test';
import { AcpDiagnosticBuffer } from '@/server/lilka/messages/outbound/adapters/acp-diagnostic-buffer';

test('SC25 bounded tail retains latest lines after continuous stderr with no newline', () => {
  const b = new AcpDiagnosticBuffer(1024);
  for (let i = 0; i < 2000; i++) b.append('x'.repeat(2048));
  b.append('\nlast line 🙂\n');
  const snapshot = b.snapshot();
  expect(snapshot.retainedBytes).toBe(1024);
  expect(snapshot.totalBytes).toBe(4096000 + Buffer.byteLength('\nlast line 🙂\n'));
  expect(snapshot.discardedBytes).toBe(snapshot.totalBytes - 1024);
  expect(snapshot.text.endsWith('last line 🙂\n')).toBe(true);
});
test('SC25 valid Unicode survives every chunk split and retained byte boundary', () => {
  const input = Buffer.from('a🙂π€漢字🙂final');
  for (let split = 0; split <= input.length; split++)
    for (const cap of [4, 5, 7, 11, 64]) {
      const b = new AcpDiagnosticBuffer(cap);
      b.append(input.subarray(0, split));
      const first = b.drain()?.text ?? '';
      b.append(input.subarray(split));
      const rest = b.drain()?.text ?? '';
      expect(first + rest).not.toContain('�');
      expect(b.snapshot().text).not.toContain('�');
      expect(b.snapshot().retainedBytes).toBeLessThanOrEqual(cap);
      if (cap === 64) expect(first + rest).toBe(input.toString());
    }
});
test('SC25 second turn logs only new diagnostics and reports dropped unread bytes', () => {
  const b = new AcpDiagnosticBuffer(64);
  b.append('first turn\n');
  expect(b.drain()?.text).toBe('first turn\n');
  expect(b.drain()).toBeNull();
  b.append('second turn\n');
  expect(b.drain()?.text).toBe('second turn\n');
  b.append('z'.repeat(1000));
  expect(b.drain()?.discardedBytes).toBe(936);
  expect(b.drain()).toBeNull();
});
test('SC25 tail does not retain oversized source buffers and invalid limits fail', () => {
  const source = Buffer.alloc(1024 * 1024, 65);
  const b = new AcpDiagnosticBuffer(16);
  b.append(source);
  source.fill(66);
  expect(b.snapshot().text).toBe('A'.repeat(16));
  for (const cap of [0, 3, NaN, Infinity, 1.1]) expect(() => new AcpDiagnosticBuffer(cap)).toThrow();
});
test('SC25 ring wrap preserves byte order for many differently sized writes', () => {
  const buffer = new AcpDiagnosticBuffer(127);
  let all = '';
  for (let index = 0; index < 1000; index++) {
    const chunk = `${index}:` + String.fromCharCode(65 + (index % 26)).repeat(index % 149);
    all += chunk;
    buffer.append(chunk);
    expect(buffer.snapshot().text).toBe(all.slice(-127));
    expect(buffer.snapshot().retainedBytes).toBe(Math.min(all.length, 127));
  }
});
