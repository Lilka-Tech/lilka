import { describe, expect, it } from 'bun:test';
import { isAllowedLocalHost, isAllowedLocalOrigin } from '@/server/shared/helpers/http/local-origin-policy';

describe('local-origin-policy', () => {
  it('allows the desktop file origin and local development origins', () => {
    expect(isAllowedLocalOrigin(undefined)).toBe(true);
    expect(isAllowedLocalOrigin('null')).toBe(true);
    expect(isAllowedLocalOrigin('http://localhost:5173')).toBe(true);
    expect(isAllowedLocalOrigin('http://127.0.0.1:3000')).toBe(true);
  });

  it('rejects remote, non-http and malformed origins', () => {
    expect(isAllowedLocalOrigin('https://evil.example')).toBe(false);
    expect(isAllowedLocalOrigin('file://')).toBe(false);
    expect(isAllowedLocalOrigin('not a url')).toBe(false);
  });

  it('only accepts loopback Host headers', () => {
    expect(isAllowedLocalHost('127.0.0.1:3000')).toBe(true);
    expect(isAllowedLocalHost('localhost:5173')).toBe(true);
    expect(isAllowedLocalHost('evil.example:3000')).toBe(false);
    expect(isAllowedLocalHost(undefined)).toBe(false);
  });
});
