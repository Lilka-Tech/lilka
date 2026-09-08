import { describe, expect, it, spyOn } from 'bun:test';
import { access, rm } from 'node:fs/promises';
import { ExternalPluginSourceService } from '@/server/lilka/plugins/domain/services/external-plugin-source.service';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';

describe('ExternalPluginSourceService', () => {
  const service = new ExternalPluginSourceService();

  it.each(['clone', 'fetch', 'checkout', 'rev-parse'])('stops after failed Git %s and cleans the checkout', async (operation) => {
    let workspace = '';
    const calls: string[] = [];
    const spy = spyOn(ExecHelper, 'execFile').mockImplementation(async (_command, args = []) => {
      calls.push(args[0]!);
      if (args[0] === 'clone') workspace = args[3]!;
      return {
        stdout: args[0] === 'rev-parse' ? 'a'.repeat(40) : '',
        stderr: args[0] === operation ? 'Owned fixture failure' : '',
        exitCode: args[0] === operation ? 128 : 0,
        signal: null,
      };
    });
    try {
      await expect(service.checkout({ owner: 'fixture', repo: 'fixture', ref: 'a'.repeat(40) })).rejects.toThrow(/Git .* failed/);
      expect(calls.at(-1)).toBe(operation);
      expect(
        await access(workspace).then(
          () => true,
          () => false,
        ),
      ).toBe(false);
    } finally {
      spy.mockRestore();
      if (workspace) await rm(workspace, { recursive: true, force: true });
    }
  });

  it('parses owner/repo input', () => {
    expect(service.parseRepoInput('acme/widgets')).toEqual({ owner: 'acme', repo: 'widgets', ref: undefined, subpath: undefined });
  });

  it('parses github url with ref', () => {
    expect(service.parseRepoInput('https://github.com/acme/widgets@v1.2.0')).toEqual({
      owner: 'acme',
      repo: 'widgets',
      ref: 'v1.2.0',
      subpath: undefined,
    });
  });

  it('parses nested subpath', () => {
    expect(service.parseRepoInput('acme/monorepo/plugins/demo')).toEqual({
      owner: 'acme',
      repo: 'monorepo',
      ref: undefined,
      subpath: 'plugins/demo',
    });
  });
});
