import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { encodeSbom } from '../../../src/infrastructure/repo/scripts/publish-ci-sbom.mjs';

describe('CI SBOM log publication', () => {
  it('preserves the complete document and proves byte integrity after recovery', () => {
    const bytes = Buffer.from(JSON.stringify({ bomFormat: 'CycloneDX', components: [{ name: 'lilka', version: '1.0.0' }] }, null, 2));
    const result = encodeSbom(bytes);
    const recovered = gunzipSync(Buffer.from(result.encoded, 'base64'));
    expect(recovered.equals(bytes)).toBe(true);
    expect(result.sha256).toBe(createHash('sha256').update(recovered).digest('hex'));
    expect(result.components).toBe(1);
  });
  it('fails publication for missing, malformed or empty SBOM content', () => {
    for (const invalid of ['', '{}', '{"bomFormat":"CycloneDX","components":[]}']) {
      expect(() => encodeSbom(Buffer.from(invalid))).toThrow();
    }
  });
});
