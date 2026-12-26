import { describe, expect, it } from 'bun:test';
import { extractTier2Invocation, formatCliHelp, parseCliArgs } from '@/cli/args';
import { CliConfigError } from '@/cli/types';

describe('CLI argument parsing', () => {
  it('parses run command options with output mode, timeout, and isolation flags', () => {
    const parsed = parseCliArgs(['run', '--output', 'ndjson', '--timeout', '60000', '--no-hooks', '--unrestricted-fs', 'hello']);
    expect(parsed.command).toBe('run');
    if (parsed.command === 'run') {
      expect(parsed.global.output).toBe('ndjson');
      expect(parsed.global.noHooks).toBe(true);
      expect(parsed.global.unrestrictedFs).toBe(true);
      expect(parsed.options.timeoutMs).toBe(60000);
      expect(parsed.options.positionals).toEqual(['hello']);
    }
  });

  it('throws CliConfigError for unsupported --output and --timeout values', () => {
    expect(() => parseCliArgs(['run', '--output', 'xml', 'hello'])).toThrow(CliConfigError);
    expect(() => parseCliArgs(['run', '--timeout', '-5', 'hello'])).toThrow(CliConfigError);
  });

  it('extracts Tier 2 commands with leading global flags', () => {
    const tier2 = extractTier2Invocation(['--no-hooks', '--output', 'json', 'chat', '--cwd', '/tmp']);
    expect(tier2?.command).toBe('chat');
    expect(tier2?.global.noHooks).toBe(true);
    expect(tier2?.global.output).toBe('json');

    const tier2Inline = extractTier2Invocation(['--output=ndjson', 'projects', 'list']);
    expect(tier2Inline?.command).toBe('projects');
    expect(tier2Inline?.global.output).toBe('ndjson');
  });

  it('formats global and run help text', () => {
    expect(formatCliHelp()).toContain('Usage: lilka <command>');
    expect(formatCliHelp('run')).toContain('--trace-out');
  });
});
