import { describe, expect, it } from 'bun:test';
import { ExternalPluginSourceService } from '@/server/lilka/plugins/domain/services/external-plugin-source.service';

describe('ExternalPluginSourceService', () => {
  const service = new ExternalPluginSourceService();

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
