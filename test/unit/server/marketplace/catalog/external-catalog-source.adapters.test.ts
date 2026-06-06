import { describe, expect, it, mock } from 'bun:test';
import { deflateRawSync } from 'node:zlib';
import { OpenVsxSourceAdapter } from '@/server/api/appearance/outbound/adapters/openvsx-source.adapter';
import { VscodeIconConverter } from '@/server/api/appearance/outbound/mappers/vscode-icon.converter';
import { HuggingFaceSourceAdapter } from '@/server/api/skill-catalog/outbound/adapters/huggingface-source.adapter';
import { SkillRegistrySourceAdapter } from '@/server/api/skill-catalog/outbound/adapters/skillregistry-source.adapter';
import { SkillsShSourceAdapter } from '@/server/api/skill-catalog/outbound/adapters/skills-sh-source.adapter';
import { GithubSkillContentHelper } from '@/server/api/skill-catalog/outbound/helpers/github-skill-content.helper';
import { APPEARANCE_CATALOG_PLACEHOLDER_TOKEN } from '@/server/shared/marketplace/appearance-catalog.constants';

const logger = { info: mock(() => {}), warn: mock(() => {}) };
const env = {
  skillsShBaseUrl: 'https://skills.test/api',
  huggingFaceCatalogBaseUrl: 'https://hf.test/api',
  huggingFaceHubBaseUrl: 'https://hf.test',
  skillRegistryBaseUrl: 'https://registry.test/api',
  skillRegistrySiteUrl: 'https://registry.test',
  openVsxBaseUrl: 'https://openvsx.test/api',
};

function createGithubSkillContentHelper(overrides: Partial<GithubSkillContentHelper> = {}): GithubSkillContentHelper {
  return {
    fetchSkillMarkdownFromRepoId: mock(async () => null),
    fetchSkillMarkdownFromRepo: mock(async () => null),
    fetchGithubTextFile: mock(async () => null),
    ...overrides,
  } as unknown as GithubSkillContentHelper;
}

describe('external catalog source adapters', () => {
  it('maps skills.sh search and content payloads', async () => {
    const httpClient = {
      getJson: mock(async (url: string) => {
        if (url.endsWith('/search')) {
          return {
            skills: [{ id: 'owner/plan-skill', name: 'Plan Skill', description: 'Planning', source: 'github.com/owner/plan-skill' }],
          };
        }
        return null;
      }),
    };
    const githubSkillContent = createGithubSkillContentHelper({
      fetchSkillMarkdownFromRepoId: mock(async () => '# Plan Skill\ndescription: Planning'),
    });
    const adapter = new SkillsShSourceAdapter(logger as any, httpClient as any, env as any, githubSkillContent);

    await expect(adapter.search('plan', 5)).resolves.toEqual([{ ref: 'skills-sh:owner/plan-skill', name: 'Plan Skill', description: 'Planning' }]);
    await expect(adapter.fetchContent('skills-sh:owner/plan-skill')).resolves.toEqual({
      ref: 'skills-sh:owner/plan-skill',
      name: 'Plan Skill',
      description: 'Planning',
      files: [{ path: 'SKILL.md', content: '# Plan Skill\ndescription: Planning' }],
    });
  });

  it('maps HuggingFace search payloads', async () => {
    const httpClient = {
      getJson: mock(async () => [{ modelId: 'team/build-skill', description: 'Build helper' }]),
    };
    const adapter = new HuggingFaceSourceAdapter(logger as any, httpClient as any, env as any, createGithubSkillContentHelper());

    await expect(adapter.search('build', 5)).resolves.toEqual([{ ref: 'huggingface:team/build-skill', name: 'build-skill', description: 'Build helper' }]);
  });

  it('downloads HuggingFace skills from Hub resolve URLs', async () => {
    const httpClient = {
      getJson: mock(async () => null),
      getText: mock(async (url: string) => {
        if (url === 'https://hf.test/team/build-skill/resolve/main/SKILL.md') {
          return '# Build Skill\ndescription: Build helper';
        }
        return null;
      }),
    };
    const adapter = new HuggingFaceSourceAdapter(logger as any, httpClient as any, env as any, createGithubSkillContentHelper());

    await expect(adapter.fetchContent('huggingface:team/build-skill')).resolves.toEqual({
      ref: 'huggingface:team/build-skill',
      name: 'Build Skill',
      description: 'Build helper',
      files: [{ path: 'SKILL.md', content: '# Build Skill\ndescription: Build helper' }],
    });
  });

  it('falls back to huggingface/skills on GitHub when Hub resolve fails', async () => {
    const httpClient = {
      getJson: mock(async () => null),
      getText: mock(async () => null),
    };
    const githubSkillContent = createGithubSkillContentHelper({
      fetchSkillMarkdownFromRepo: mock(async () => '# HF CLI\ndescription: Official HF skill'),
    });
    const adapter = new HuggingFaceSourceAdapter(logger as any, httpClient as any, env as any, githubSkillContent);

    await expect(adapter.fetchContent('huggingface:huggingface/hf-cli')).resolves.toEqual({
      ref: 'huggingface:huggingface/hf-cli',
      name: 'HF CLI',
      description: 'Official HF skill',
      files: [{ path: 'SKILL.md', content: '# HF CLI\ndescription: Official HF skill' }],
    });
    expect(githubSkillContent.fetchSkillMarkdownFromRepo).toHaveBeenCalledWith('huggingface', 'skills', ['hf-cli']);
  });

  it('maps SkillRegistry search payloads', async () => {
    const httpClient = {
      getJson: mock(async () => [{ id: 'skill-1', name: 'Review Skill', description: 'Review helper' }]),
    };
    const adapter = new SkillRegistrySourceAdapter(logger as any, httpClient as any, env as any);

    await expect(adapter.search('review', 5)).resolves.toEqual([{ ref: 'skillregistry:skill-1', name: 'Review Skill', description: 'Review helper' }]);
  });

  it('downloads SkillRegistry skills from public markdown URLs', async () => {
    const httpClient = {
      getText: mock(async (url: string) => {
        if (url === 'https://registry.test/skills/github.md') {
          return '---\nname: github\ndescription: GitHub helper\n---\n# GitHub Skill';
        }
        return null;
      }),
    };
    const adapter = new SkillRegistrySourceAdapter(logger as any, httpClient as any, env as any);

    await expect(adapter.fetchContent('skillregistry:github')).resolves.toEqual({
      ref: 'skillregistry:github',
      name: 'github',
      description: 'GitHub helper',
      files: [{ path: 'SKILL.md', content: '---\nname: github\ndescription: GitHub helper\n---\n# GitHub Skill' }],
    });
  });

  it('lists OpenVSX themes without downloading VSIX files', async () => {
    const httpClient = {
      getJson: mock(async (url: string) => {
        if (url.endsWith('/-/search')) {
          return {
            extensions: [
              {
                namespace: 'acme',
                name: 'night',
                displayName: 'Night',
                description: 'Dark theme',
                version: '1.0.0',
                files: { download: 'https://cdn.test/acme.night.vsix' },
              },
            ],
          };
        }
        return null;
      }),
      getArrayBuffer: mock(async () => {
        throw new Error('should not download VSIX during listing');
      }),
    };
    const adapter = new OpenVsxSourceAdapter(
      logger as any,
      { convert: mock(() => ({ tokens: { foreground: '#fff' }, editor: { background: '#000' } })) } as any,
      { convert: mock(() => null) } as any,
      httpClient as any,
      env as any,
    );

    await expect(adapter.listThemes('night', 5)).resolves.toEqual([
      {
        ref: 'openvsx:acme.night',
        name: 'Night',
        description: 'Dark theme',
        tokens: { [APPEARANCE_CATALOG_PLACEHOLDER_TOKEN]: '1' },
        editor: null,
        preview: null,
      },
    ]);
    expect(httpClient.getArrayBuffer).not.toHaveBeenCalled();
  });

  it('resolves OpenVSX themes by downloading VSIX assets', async () => {
    const vsix = createVsix({
      'extension/package.json': JSON.stringify({ contributes: { themes: [{ label: 'Night', path: './themes/night.json' }] } }),
      'extension/themes/night.json': JSON.stringify({ colors: { 'editor.foreground': '#ffffff' }, tokenColors: [] }),
    });
    const httpClient = {
      getJson: mock(async (url: string) => {
        if (url.endsWith('/acme/night/latest')) {
          return {
            namespace: 'acme',
            name: 'night',
            displayName: 'Night',
            description: 'Dark theme',
            version: '1.0.0',
            files: { download: 'https://cdn.test/acme.night.vsix' },
          };
        }
        return null;
      }),
      getArrayBuffer: mock(async () => vsix),
    };
    const themeConverter = { convert: mock(() => ({ tokens: { foreground: '#fff' }, editor: { background: '#000' } })) };
    const adapter = new OpenVsxSourceAdapter(logger as any, themeConverter as any, { convert: mock(() => null) } as any, httpClient as any, env as any);

    await expect(adapter.resolveTheme('openvsx:acme.night')).resolves.toEqual({
      ref: 'openvsx:acme.night',
      name: 'Night',
      description: 'Dark theme',
      tokens: { foreground: '#fff' },
      editor: { background: '#000' },
      preview: null,
    });
    expect(httpClient.getArrayBuffer).toHaveBeenCalledWith('https://cdn.test/acme.night.vsix');
    expect(themeConverter.convert).toHaveBeenCalledWith({ colors: { 'editor.foreground': '#ffffff' }, tokenColors: [] });
  });

  it('resolves OpenVSX icon themes from downloaded VSIX assets', async () => {
    const vsix = createVsix({
      'extension/package.json': JSON.stringify({ contributes: { iconThemes: [{ label: 'Icons', path: './icons/manifest.json' }] } }),
      'extension/icons/manifest.json': JSON.stringify({
        iconDefinitions: { _file: { iconPath: './file.svg' } },
        file: '_file',
        fileExtensions: { ts: '_file' },
      }),
      'extension/icons/file.svg': '<svg />',
    });
    const httpClient = {
      getJson: mock(async (url: string) => {
        if (url.endsWith('/acme/icons/latest')) {
          return {
            namespace: 'acme',
            name: 'icons',
            displayName: 'Icons',
            description: 'Icon theme',
            version: '1.0.0',
            files: { download: 'https://cdn.test/acme.icons.vsix' },
          };
        }
        return null;
      }),
      getArrayBuffer: mock(async () => vsix),
    };
    const adapter = new OpenVsxSourceAdapter(logger as any, { convert: mock() } as any, new VscodeIconConverter(), httpClient as any, env as any);

    await expect(adapter.resolveIcon('openvsx:acme.icons')).resolves.toEqual({
      ref: 'openvsx:acme.icons',
      name: 'Icons',
      description: 'Icon theme',
      definition: { fileIcons: { '.ts': '_file' }, folderIcons: {} },
      assets: { _file: `data:image/svg+xml;base64,${Buffer.from('<svg />').toString('base64')}` },
      fallback: { file: '_file', folder: 'Folder', folderOpen: 'Folder' },
    });
  });

  it('resolves OpenVSX icon themes when contributed manifest points to a generated modified file', async () => {
    const vsix = createVsix({
      'extension/package.json': JSON.stringify({ contributes: { iconThemes: [{ label: 'Symbols', path: './src/symbol-icon-theme.modified.json' }] } }),
      'extension/src/symbol-icon-theme.json': JSON.stringify({
        iconDefinitions: { _ts: { iconPath: './icons/typescript.svg' } },
        file: '_ts',
        fileExtensions: { ts: '_ts' },
      }),
      'extension/src/icons/typescript.svg': '<svg />',
    });
    const httpClient = {
      getJson: mock(async (url: string) => {
        if (url.endsWith('/castrogusttavo/symbols/latest')) {
          return {
            namespace: 'castrogusttavo',
            name: 'symbols',
            displayName: 'Symbols',
            description: 'A simple file icon theme for VS Code',
            version: '1.0.0',
            files: { download: 'https://cdn.test/symbols.vsix' },
          };
        }
        return null;
      }),
      getArrayBuffer: mock(async () => vsix),
    };
    const adapter = new OpenVsxSourceAdapter(logger as any, { convert: mock() } as any, new VscodeIconConverter(), httpClient as any, env as any);

    await expect(adapter.resolveIcon('openvsx:castrogusttavo.symbols')).resolves.toMatchObject({
      ref: 'openvsx:castrogusttavo.symbols',
      name: 'Symbols',
      definition: { fileIcons: { '.ts': '_ts' }, folderIcons: {} },
      assets: { _ts: `data:image/svg+xml;base64,${Buffer.from('<svg />').toString('base64')}` },
    });
  });

  it('does not list OpenVSX icon-only extensions as color themes', async () => {
    const httpClient = {
      getJson: mock(async (url: string) => {
        if (url.endsWith('/-/search')) {
          return {
            extensions: [
              {
                namespace: 'castrogusttavo',
                name: 'symbols',
                displayName: 'Symbols',
                description: 'A simple file icon theme for VS Code',
                version: '1.0.0',
                categories: ['Icon Themes'],
              },
              {
                namespace: 'acme',
                name: 'night',
                displayName: 'Night',
                description: 'A color theme',
                version: '1.0.0',
                categories: ['Themes'],
              },
            ],
          };
        }
        return null;
      }),
    };
    const adapter = new OpenVsxSourceAdapter(logger as any, { convert: mock() } as any, new VscodeIconConverter(), httpClient as any, env as any);

    await expect(adapter.listThemes('symbols', 10)).resolves.toEqual([
      {
        ref: 'openvsx:acme.night',
        name: 'Night',
        description: 'A color theme',
        tokens: { [APPEARANCE_CATALOG_PLACEHOLDER_TOKEN]: '1' },
        editor: null,
        preview: null,
      },
    ]);
  });

  it('returns null when OpenVSX theme resolution cannot download VSIX', async () => {
    const httpClient = {
      getJson: mock(async () => ({
        namespace: 'acme',
        name: 'broken',
        displayName: 'Broken',
        description: 'Broken theme',
        version: '1.0.0',
        files: { download: 'https://cdn.test/broken.vsix' },
      })),
      getArrayBuffer: mock(async () => new ArrayBuffer(8)),
    };
    const adapter = new OpenVsxSourceAdapter(
      logger as any,
      { convert: mock(() => ({ tokens: { foreground: '#fff' }, editor: null })) } as any,
      { convert: mock(() => null) } as any,
      httpClient as any,
      env as any,
    );

    await expect(adapter.resolveTheme('openvsx:acme.broken')).resolves.toBeNull();
  });

  it('returns empty results for invalid payloads', async () => {
    const httpClient = { getJson: mock(async () => ({ invalid: true })) };
    const githubSkillContent = createGithubSkillContentHelper();

    await expect(new SkillsShSourceAdapter(logger as any, httpClient as any, env as any, githubSkillContent).search('plan', 5)).resolves.toEqual([]);
    await expect(new HuggingFaceSourceAdapter(logger as any, httpClient as any, env as any, githubSkillContent).search('plan', 5)).resolves.toEqual([]);
    await expect(new SkillRegistrySourceAdapter(logger as any, httpClient as any, env as any).search('plan', 5)).resolves.toEqual([]);

    const adapter = new OpenVsxSourceAdapter(
      logger as any,
      { convert: mock(() => ({ tokens: {}, editor: null })) } as any,
      { convert: mock(() => null) } as any,
      httpClient as any,
      env as any,
    );
    await expect(adapter.listThemes('theme', 5)).resolves.toEqual([]);
  });

  it('rejects payloads with invalid optional field types', async () => {
    const githubSkillContent = createGithubSkillContentHelper();

    await expect(
      new SkillsShSourceAdapter(
        logger as any,
        { getJson: mock(async () => ({ skills: [{ name: 'Plan Skill', description: 'Planning' }] })) } as any,
        env as any,
        githubSkillContent,
      ).search('plan', 5),
    ).resolves.toEqual([]);

    await expect(
      new SkillsShSourceAdapter(logger as any, { getJson: mock(async () => ({ invalid: true })) } as any, env as any, githubSkillContent).fetchContent(
        'skills-sh:owner/plan-skill',
      ),
    ).resolves.toBeNull();

    await expect(
      new HuggingFaceSourceAdapter(
        logger as any,
        { getJson: mock(async () => [{ modelId: 'team/build-skill', description: {} }]) } as any,
        env as any,
        githubSkillContent,
      ).search('build', 5),
    ).resolves.toEqual([]);

    await expect(
      new SkillRegistrySourceAdapter(
        logger as any,
        { getJson: mock(async () => [{ id: 'skill-1', name: 'Review Skill', description: {} }]) } as any,
        env as any,
      ).search('review', 5),
    ).resolves.toEqual([]);

    const openVsxAdapter = new OpenVsxSourceAdapter(
      logger as any,
      { convert: mock(() => ({ tokens: { foreground: '#fff' }, editor: null })) } as any,
      { convert: mock(() => null) } as any,
      { getJson: mock(async () => ({ extensions: [{ namespace: 'acme', name: 'night', displayName: {}, version: '1.0.0' }] })) } as any,
      env as any,
    );

    await expect(openVsxAdapter.listThemes('night', 5)).resolves.toEqual([]);
  });
});

function createVsix(files: Record<string, string>): ArrayBuffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBuffer = Buffer.from(name);
    const compressed = deflateRawSync(Buffer.from(content));
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(Buffer.byteLength(content), 22);
    localHeader.writeUInt16LE(nameBuffer.length, 26);
    localParts.push(localHeader, nameBuffer, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt32LE(0, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(Buffer.byteLength(content), 24);
    centralHeader.writeUInt16LE(nameBuffer.length, 28);
    centralHeader.writeUInt32LE(offset, 42);
    centralParts.push(centralHeader, nameBuffer);

    offset += localHeader.length + nameBuffer.length + compressed.length;
  }

  const localData = Buffer.concat(localParts);
  const centralDirectory = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(localData.length, 16);

  const zip = Buffer.concat([localData, centralDirectory, eocd]);
  return zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
}
