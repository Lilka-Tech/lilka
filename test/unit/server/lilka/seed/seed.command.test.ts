import { describe, expect, it } from 'bun:test';
import { SeedArgsParser } from '@/server/lilka/seed/seed.command';

describe('SeedArgsParser.parse', () => {
  it('returns all scopes by default', () => {
    const result = SeedArgsParser.parse([]);
    expect(result).toEqual({ only: null, clear: false });
  });

  it('parses --only flag', () => {
    const result = SeedArgsParser.parse(['--only=marketplace']);
    expect(result).toEqual({ only: 'marketplace', clear: false });
  });

  it('parses --clear flag', () => {
    const result = SeedArgsParser.parse(['--clear']);
    expect(result).toEqual({ only: null, clear: true });
  });

  it('combines flags', () => {
    const result = SeedArgsParser.parse(['--only=agents', '--clear']);
    expect(result).toEqual({ only: 'agents', clear: true });
  });

  it('ignores unknown flags', () => {
    const result = SeedArgsParser.parse(['--foo=bar']);
    expect(result).toEqual({ only: null, clear: false });
  });

  it('throws on invalid --only value', () => {
    expect(() => SeedArgsParser.parse(['--only=bogus'])).toThrow(/Invalid --only value/);
  });
});
