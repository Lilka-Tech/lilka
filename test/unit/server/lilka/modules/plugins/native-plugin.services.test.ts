import { afterEach, describe, expect, it } from 'bun:test';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { NativePluginService } from '@/server/lilka/plugins/application/services/native-plugin.service';
import { NativePluginHookMapperService } from '@/server/lilka/plugins/domain/services/native-plugin-hook-mapper.service';
import { NativePluginInspectorService } from '@/server/lilka/plugins/domain/services/native-plugin-inspector.service';
import { NativePluginStorageService } from '@/server/lilka/plugins/outbound/native-plugin-storage.service';
import { loadJsZip } from '@/server/shared/helpers/jszip-runtime.helper';

describe('NativePluginHookMapperService', () => {
  const mapper = new NativePluginHookMapperService();

  it('maps PostToolUse to the tool_calling_after event', () => {
    const components = mapper.mapManifest(
      {
        PostToolUse: [{ matcher: 'Write|Edit', hooks: [{ type: 'command', command: 'echo validate' }] }],
      },
      'demo-plugin',
      'hooks/hooks.json',
    );
    expect(components).toHaveLength(1);
    expect(components[0].compatibility).toBe('supported');
    expect(components[0].config.hookEvent).toBe('tool_calling_after');
    expect(components[0].config.resumePrompt).toContain('echo validate');
  });

  it('maps PreToolUse to tool_calling_before', () => {
    const components = mapper.mapManifest({ PreToolUse: [{ hooks: [{ type: 'command', command: 'echo pre' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(components[0].config.hookEvent).toBe('tool_calling_before');
  });

  it('maps SessionStart to session_start (now supported)', () => {
    const components = mapper.mapManifest({ SessionStart: [{ hooks: [{ type: 'command', command: 'echo start' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(components[0].compatibility).toBe('supported');
    expect(components[0].config.hookEvent).toBe('session_start');
  });

  it('maps SessionEnd to session_end', () => {
    const components = mapper.mapManifest({ SessionEnd: [{ hooks: [{ type: 'command', command: 'echo end' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(components[0].config.hookEvent).toBe('session_end');
  });

  it('maps UserPromptSubmit to user_message_before', () => {
    const components = mapper.mapManifest({ UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'echo prompt' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(components[0].config.hookEvent).toBe('user_message_before');
  });

  it('maps Stop to agent_message_after and SubagentStop to subagent_stop', () => {
    const stop = mapper.mapManifest({ Stop: [{ hooks: [{ type: 'command', command: 'echo stop' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(stop[0].config.hookEvent).toBe('agent_message_after');
    const subagent = mapper.mapManifest({ SubagentStop: [{ hooks: [{ type: 'command', command: 'echo substop' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(subagent[0].config.hookEvent).toBe('subagent_stop');
  });

  it('maps PreCompact/PostCompact to the compression events and Error to tool_calling_error', () => {
    const pre = mapper.mapManifest({ PreCompact: [{ hooks: [{ type: 'command', command: 'echo pre' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(pre[0].config.hookEvent).toBe('context_compression_before');
    const post = mapper.mapManifest({ PostCompact: [{ hooks: [{ type: 'command', command: 'echo post' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(post[0].config.hookEvent).toBe('context_compression_after');
    const error = mapper.mapManifest({ Error: [{ hooks: [{ type: 'command', command: 'echo err' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(error[0].config.hookEvent).toBe('tool_calling_error');
  });

  it('marks unknown native events as unsupported metadata', () => {
    const components = mapper.mapManifest({ Notification: [{ hooks: [{ type: 'command', command: 'echo notify' }] }] }, 'demo-plugin', 'hooks/hooks.json');
    expect(components[0].compatibility).toBe('unsupported');
    expect(components[0].config.hookEvent).toBeNull();
  });
});

describe('NativePluginInspectorService', () => {
  const inspector = () => new NativePluginInspectorService(new NativePluginHookMapperService());
  const roots: string[] = [];

  async function fixture(files: Record<string, string>) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-plugin-inspector-'));
    roots.push(root);
    for (const [relative, content] of Object.entries(files)) {
      const target = path.join(root, relative);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, content);
    }
    return root;
  }

  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
  });

  it('inspects a Codex plugin with a skill and namespaced MCP', async () => {
    const root = await fixture({
      '.codex-plugin/plugin.json': JSON.stringify({ name: 'Example Plugin', version: '1.2.3' }),
      'skills/review/SKILL.md': '---\nname: Review\ndescription: Reviews code\n---\nInstructions',
      '.mcp.json': JSON.stringify({ mcpServers: { github: { command: 'node', args: ['server.js'], env: { TOKEN: '${GITHUB_TOKEN}' } } } }),
    });
    const result = await inspector().inspect(root);
    expect(result.format).toBe('codex');
    expect(result.components.map((item) => item.namespace)).toEqual(['example-plugin/skill/review', 'example-plugin/mcp/github']);
    expect(result.components[1].requiredSecrets).toEqual(['GITHUB_TOKEN']);
  });

  it('requires explicit selection for a dual-manifest package', async () => {
    const root = await fixture({ '.codex-plugin/plugin.json': '{"name":"Dual"}', '.claude-plugin/plugin.json': '{"name":"Dual"}' });
    await expect(inspector().inspect(root)).rejects.toThrow('select a format explicitly');
    expect((await inspector().inspect(root, 'claude')).format).toBe('claude');
  });

  it('parses Claude agents and maps supported events to stable Lilka Hook boundaries', async () => {
    const root = await fixture({
      '.claude-plugin/plugin.json': '{"name":"Claude Native"}',
      'agents/reviewer.md': '---\nname: Reviewer\ndescription: Reviews code\n---\nYou review code.',
      'hooks/hooks.json':
        '{"PostToolUse":[{"matcher":"Write|Edit","hooks":[{"type":"command","command":"echo validate"}]}],"SessionStart":[{"hooks":[{"type":"command","command":"echo start"}]}],"SessionEnd":[{"hooks":[{"type":"command","command":"echo end"}]}]}',
    });
    const result = await inspector().inspect(root);
    expect(result.components.some((item) => item.kind === 'agent' && item.compatibility === 'supported')).toBe(true);
    const mappedHook = result.components.find(
      (item) => item.kind === 'hook' && item.config.nativeEvent === 'PostToolUse' && item.config.hookEvent === 'tool_calling_after',
    );
    const sessionEndHook = result.components.find(
      (item) => item.kind === 'hook' && item.config.nativeEvent === 'SessionEnd' && item.config.hookEvent === 'session_end',
    );
    const sessionStartHook = result.components.find((item) => item.kind === 'hook' && item.config.nativeEvent === 'SessionStart');
    expect(mappedHook?.compatibility).toBe('supported');
    expect(sessionEndHook?.compatibility).toBe('supported');
    expect(sessionStartHook?.config.hookEvent).toBe('session_start');
    expect(sessionStartHook?.compatibility).toBe('supported');
  });

  it('inspects explicitly listed Claude skill paths', async () => {
    const root = await fixture({
      '.claude-plugin/plugin.json': JSON.stringify({
        name: 'mattpocock-skills',
        skills: ['./skills/productivity/grill-me'],
      }),
      'skills/productivity/grill-me/SKILL.md': '---\nname: grill-me\ndescription: Grill the plan\n---\nAsk hard questions.',
    });
    const result = await inspector().inspect(root, 'claude');
    expect(result.components).toEqual([
      expect.objectContaining({
        kind: 'skill',
        name: 'grill-me',
        namespace: 'mattpocock-skills/skill/grill-me',
        sourcePath: 'skills/productivity/grill-me/SKILL.md',
      }),
    ]);
  });

  it('never returns embedded MCP environment values', async () => {
    const root = await fixture({
      '.codex-plugin/plugin.json': '{"name":"Unsafe"}',
      '.mcp.json': JSON.stringify({ mcpServers: { unsafe: { command: 'node', env: { API_TOKEN: 'literal-secret' } } } }),
    });
    const result = await inspector().inspect(root);
    expect(result.components[0].compatibility).toBe('invalid');
    expect((result.components[0].config.env as Record<string, string>).API_TOKEN).toBe('');
    expect(JSON.stringify(result)).not.toContain('literal-secret');
  });
});

describe('NativePluginService portable requirements', () => {
  const requirement = {
    projectId: 'project-a',
    requirementRef: 'plugin:qa',
    format: 'codex',
    version: '1.0.0',
    digest: 'a'.repeat(64),
    source: { type: 'local-import' },
    componentRefs: ['skill:qa'],
    bindings: [{ agentRef: 'agent:qa', componentRef: 'skill:qa' }],
    status: 'unresolved',
    resolvedPluginId: null,
    message: 'Private local diagnostic',
  };

  function buildService(installed = false) {
    const queries: unknown[] = [];
    const service = new NativePluginService(
      {
        find: async () => (installed ? [{ id: 'plugin-id', namespace: 'qa', format: 'codex', status: 'installed', activeVersionId: 'version-id' }] : []),
      } as never,
      { findOne: async () => ({ id: 'version-id', version: '2.0.0', digest: 'b'.repeat(64), provenance: 'local-import' }) } as never,
      { find: async () => [] } as never,
      { find: async () => [] } as never,
      {} as never,
      {
        find: async (query: any) => {
          queries.push(query);
          return query.where.projectId === requirement.projectId ? [requirement] : [];
        },
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    return { service, queries };
  }

  it('retains unresolved portable requirements without exposing local resolution state or dropping bindings', async () => {
    const { service, queries } = buildService();
    const output = await service.portableRequirements('project-a', new Map());
    expect(output).toEqual([
      {
        ref: requirement.requirementRef,
        format: 'codex',
        version: '1.0.0',
        digest: requirement.digest,
        source: requirement.source,
        componentRefs: requirement.componentRefs,
        bindings: requirement.bindings,
        resolved: false,
      },
    ]);
    expect(queries).toEqual([{ where: { projectId: 'project-a' } }]);
    expect(JSON.stringify(output)).not.toContain('Private local diagnostic');
  });

  it('preserves the required immutable version when a different local version is installed', async () => {
    const { service } = buildService(true);
    const output = await service.portableRequirements('project-a', new Map());
    expect(output).toHaveLength(1);
    expect(output[0]).toMatchObject({ ref: 'plugin:qa', version: '1.0.0', digest: requirement.digest, resolved: false });
  });

  it('does not export another project requirements', async () => {
    const { service } = buildService();
    expect(await service.portableRequirements('project-b', new Map())).toEqual([]);
  });
});

describe('NativePluginStorageService', () => {
  const roots: string[] = [];

  async function root() {
    const value = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-plugin-storage-'));
    roots.push(value);
    return value;
  }

  afterEach(async () => {
    delete process.env.LILKA_PLUGIN_STORAGE_PATH;
    await Promise.all(roots.splice(0).map((value) => fs.rm(value, { recursive: true, force: true })));
  });

  it('excludes Git internals from staged plugin content and its portable digest', async () => {
    const source = await root();
    process.env.LILKA_PLUGIN_STORAGE_PATH = await root();
    await fs.mkdir(path.join(source, '.codex-plugin'));
    await fs.writeFile(path.join(source, '.codex-plugin/plugin.json'), JSON.stringify({ name: 'git-root', version: '1.0.0' }));
    const storage = new NativePluginStorageService();
    const expectedDigest = await storage.digest(source);
    await fs.mkdir(path.join(source, '.git'));
    await fs.writeFile(path.join(source, '.git/config'), 'QA_PRIVATE_REPOSITORY_CONFIGURATION');
    const staged = await storage.stage(source);
    try {
      expect(
        await fs.access(path.join(staged.root, '.git')).then(
          () => true,
          () => false,
        ),
      ).toBe(false);
      expect(await storage.digest(staged.root)).toBe(expectedDigest);
      expect(await storage.digest(source)).toBe(expectedDigest);
    } finally {
      await staged.cleanup();
    }
  });

  it.each(['', 'package/'])('keeps a minimal archived plugin readable with wrapper %s', async (prefix) => {
    const source = await root();
    process.env.LILKA_PLUGIN_STORAGE_PATH = await root();
    const JSZip = await loadJsZip();
    const archive = new JSZip();
    archive.file(`${prefix}.codex-plugin/plugin.json`, JSON.stringify({ name: 'archive', version: '1.0.0' }));
    archive.file(`${prefix}.git/config`, 'QA_PRIVATE_GIT_CONFIGURATION');
    const zip = path.join(source, 'plugin.zip');
    await fs.writeFile(zip, await archive.generateAsync({ type: 'nodebuffer' }));
    const staged = await new NativePluginStorageService().stage(zip);
    try {
      expect(JSON.parse(await fs.readFile(path.join(staged.root, '.codex-plugin/plugin.json'), 'utf8')).name).toBe('archive');
      expect(
        await fs.access(path.join(staged.root, '.git')).then(
          () => true,
          () => false,
        ),
      ).toBe(false);
    } finally {
      await staged.cleanup();
    }
  });

  it.each(['.codex-plugin', '.claude-plugin'])('preserves a minimal plugin root containing only %s', async (manifestDirectory) => {
    const source = await root();
    process.env.LILKA_PLUGIN_STORAGE_PATH = await root();
    await fs.mkdir(path.join(source, manifestDirectory));
    await fs.writeFile(path.join(source, manifestDirectory, 'plugin.json'), JSON.stringify({ name: 'minimal', version: '1.0.0' }));
    const storage = new NativePluginStorageService();
    const staged = await storage.stage(source);
    try {
      expect(await storage.digest(staged.root)).toBe(await storage.digest(source));
      expect(JSON.parse(await fs.readFile(path.join(staged.root, manifestDirectory, 'plugin.json'), 'utf8')).name).toBe('minimal');
    } finally {
      await staged.cleanup();
    }
  });

  it('produces a stable digest independent of the source directory', async () => {
    const first = await root();
    const second = await root();
    for (const value of [first, second]) {
      await fs.mkdir(path.join(value, 'skills'), { recursive: true });
      await fs.writeFile(path.join(value, 'skills', 'SKILL.md'), 'same');
    }
    const storage = new NativePluginStorageService();
    expect(await storage.digest(first)).toBe(await storage.digest(second));
  });

  it('rejects symlinks that escape the plugin root while staging a directory', async () => {
    const source = await root();
    const destination = await root();
    const outside = await root();
    process.env.LILKA_PLUGIN_STORAGE_PATH = destination;
    await fs.writeFile(path.join(outside, 'secret.txt'), 'data');
    await fs.symlink(path.join(outside, 'secret.txt'), path.join(source, 'link.txt'));
    await expect(new NativePluginStorageService().stage(source)).rejects.toThrow('symlink escapes root');
  });

  it('materializes in-root symlinks while staging a directory', async () => {
    const source = await root();
    const destination = await root();
    process.env.LILKA_PLUGIN_STORAGE_PATH = destination;
    await fs.writeFile(path.join(source, 'CLAUDE.md'), '# Agent guide');
    await fs.symlink(path.join(source, 'CLAUDE.md'), path.join(source, 'AGENTS.md'));
    const staged = await new NativePluginStorageService().stage(source);
    try {
      const agents = await fs.readFile(path.join(staged.root, 'AGENTS.md'), 'utf8');
      const stat = await fs.lstat(path.join(staged.root, 'AGENTS.md'));
      expect(agents).toBe('# Agent guide');
      expect(stat.isSymbolicLink()).toBe(false);
    } finally {
      await staged.cleanup();
    }
  });
});
