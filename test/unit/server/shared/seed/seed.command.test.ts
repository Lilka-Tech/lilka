import { describe, expect, it } from 'bun:test';
import { parseSeedArgs } from '@/server/shared/seed/seed.command';

describe('parseSeedArgs', () => {
  it('returns all scopes by default', () => {
    const result = parseSeedArgs([]);
    expect(result).toEqual({ only: null, clear: false });
  });

  it('parses --only flag', () => {
    const result = parseSeedArgs(['--only=marketplace']);
    expect(result).toEqual({ only: 'marketplace', clear: false });
  });

  it('parses --clear flag', () => {
    const result = parseSeedArgs(['--clear']);
    expect(result).toEqual({ only: null, clear: true });
  });

  it('combines flags', () => {
    const result = parseSeedArgs(['--only=agents', '--clear']);
    expect(result).toEqual({ only: 'agents', clear: true });
  });

  it('ignores unknown flags', () => {
    const result = parseSeedArgs(['--foo=bar']);
    expect(result).toEqual({ only: null, clear: false });
  });

  it('throws on invalid --only value', () => {
    expect(() => parseSeedArgs(['--only=bogus'])).toThrow(/Invalid --only value/);
  });
});
