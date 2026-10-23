import { describe, expect, it } from 'bun:test';
import { assertPublicHostname, isAllowedPublicResultUrl } from '@/server/shared/security/public-egress.helper';

describe('public-egress.helper', () => {
  it('rejects localhost hostnames', async () => {
    await expect(assertPublicHostname('localhost')).rejects.toThrow(/localhost/i);
  });

  it('allows public hostnames', async () => {
    await expect(assertPublicHostname('example.com')).resolves.toBeUndefined();
  });

  it('filters non-http(s) result URLs', () => {
    expect(isAllowedPublicResultUrl('https://example.com/a')).toBe(true);
    expect(isAllowedPublicResultUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedPublicResultUrl('file:///etc/passwd')).toBe(false);
  });
});
