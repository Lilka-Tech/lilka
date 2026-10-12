import { afterEach, describe, expect, it } from 'bun:test';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { NativePluginHookMapperService } from '@/server/lilka/plugins/domain/services/native-plugin-hook-mapper.service';
import { NativePluginInspectorService } from '@/server/lilka/plugins/domain/services/native-plugin-inspector.service';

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

describe('NativePluginInspectorService', () => {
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
