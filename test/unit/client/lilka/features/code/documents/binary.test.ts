import { describe, expect, it } from 'bun:test';
import { base64ToUint8, uint8ToBase64 } from '@/client/lilka/features/code/documents/binary';

describe('binary helpers', () => {
  it('round-trips arbitrary bytes through base64', () => {
    const bytes = new Uint8Array([0, 1, 2, 65, 66, 67, 250, 255, 128, 10]);
    const encoded = uint8ToBase64(bytes);
    expect(base64ToUint8(encoded)).toEqual(bytes);
  });

  it('encodes an empty buffer as an empty string', () => {
    expect(uint8ToBase64(new Uint8Array([]))).toBe('');
    expect(base64ToUint8('')).toEqual(new Uint8Array([]));
  });

  it('matches Node Buffer base64 encoding', () => {
    const bytes = new Uint8Array([80, 75, 3, 4]); // "PK.." zip magic
    expect(uint8ToBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
  });
});
