import { describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  buildManagedStdioEnv,
  type ManagedMcpClientHandle,
  OpenComputerUseMcpAdapter,
} from '@/server/lilka/handoff/outbound/adapters/open-computer-use-mcp.adapter';

const ALL_12_TOOLS = [
  'list_apps',
  'list_windows',
  'query',
  'get_app_state',
  'click',
  'perform_secondary_action',
  'scroll',
  'drag',
  'type_text',
  'press_key',
  'set_value',
  'select_text',
];

describe('OpenComputerUseMcpAdapter', () => {
  it('maps all 12 open-computer-use tools, parses structured responses + images, and reports PID/health', async () => {
    const recordedCalls: Array<{
      name: string;
      args?: Record<string, unknown>;
    }> = [];
    let closed = false;

    const fakeHandle: ManagedMcpClientHandle = {
      pid: 42420,
      listTools: async () => ({
        tools: ALL_12_TOOLS.map((name) => ({ name })),
      }),
      callTool: async ({ name, arguments: args }) => {
        recordedCalls.push({ name, args });
        if (name === 'list_apps') {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify([
                  {
                    name: 'Slack',
                    bundleId: 'com.tinyspeck.slackmacgap',
                    pid: 100,
                  },
                ]),
              },
            ],
          };
        }
        if (name === 'list_windows') {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify([{ id: 7, title: 'Engineering', app: 'Slack', focused: true }]),
              },
            ],
          };
        }
        if (name === 'query') {
          return {
            content: [
              {
                type: 'text',
                text: '[el_1] AXButton "Send" (x=500, y=620, w=80, h=32)',
              },
            ],
          };
        }
        if (name === 'get_app_state') {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  app: 'Slack',
                  windowTitle: 'Engineering',
                  elements: [
                    {
                      id: 'el_1',
                      role: 'AXButton',
                      label: 'Send',
                      bounds: { x: 500, y: 620, width: 80, height: 32 },
                    },
                  ],
                }),
              },
              { type: 'image', data: 'FAKE_PNG_B64', mimeType: 'image/png' },
            ],
          };
        }
        return { content: [{ type: 'text', text: `ok:${name}` }] };
      },
      close: async () => {
        closed = true;
      },
    };

    const adapter = new OpenComputerUseMcpAdapter(undefined, undefined, {
      detectOcuCommand: async () => ({ command: 'ocu', args: [] }),
      managedClientFactory: async () => fakeHandle,
    });

    const probe = await adapter.probeHealth();
    expect(probe.ok).toBe(true);
    expect(probe.mode).toBe('managed_stdio');
    expect(probe.pid).toBe(42420);
    expect(probe.appCount).toBe(1);
    expect(probe.tools).toEqual(ALL_12_TOOLS);
    expect(adapter.getManagedServerPid()).toBe(42420);

    const windows = await adapter.listWindows({ app: 'Slack' });
    expect(windows[0].title).toBe('Engineering');

    const queried = await adapter.query({ app: 'Slack', text: 'Send' });
    expect(queried).toHaveLength(1);
    expect(queried[0].id).toBe('el_1');
    expect(queried[0].bounds?.x).toBe(500);

    const state = await adapter.getAppState({
      app: 'Slack',
      includeScreenshot: true,
    });
    expect(state.elements[0].label).toBe('Send');
    expect(state.screenshotBase64).toBe('FAKE_PNG_B64');

    expect((await adapter.click({ elementId: 'el_1', app: 'Slack' })).ok).toBe(true);
    expect(
      (
        await adapter.performSecondaryAction({
          elementId: 'el_1',
          app: 'Slack',
        })
      ).ok,
    ).toBe(true);
    expect((await adapter.scroll({ deltaY: -200, app: 'Slack' })).ok).toBe(true);
    expect(
      (
        await adapter.drag({
          startX: 10,
          startY: 20,
          endX: 110,
          endY: 120,
          app: 'Slack',
        })
      ).ok,
    ).toBe(true);
    expect((await adapter.typeText({ text: 'hello', app: 'Slack' })).ok).toBe(true);
    expect(
      (
        await adapter.pressKey({
          key: 'k',
          modifiers: ['command'],
          app: 'Slack',
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await adapter.setValue({
          elementId: 'el_2',
          text: 'world',
          app: 'Slack',
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await adapter.selectText({
          elementId: 'el_2',
          cursorMode: 'select',
          app: 'Slack',
        })
      ).ok,
    ).toBe(true);

    const byName = new Map(recordedCalls.map((c) => [c.name, c.args]));
    expect(byName.get('click')).toEqual({
      element_index: 'el_1',
      app: 'Slack',
    });
    expect(byName.get('perform_secondary_action')).toEqual({
      element_index: 'el_1',
      app: 'Slack',
      action: 'AXShowMenu',
    });
    expect(byName.get('scroll')?.direction).toBe('up');
    expect(byName.get('drag')).toEqual({
      from_x: 10,
      from_y: 20,
      to_x: 110,
      to_y: 120,
      app: 'Slack',
    });
    expect(byName.get('press_key')).toEqual({ key: 'command+k', app: 'Slack' });
    expect(byName.get('set_value')).toEqual({
      value: 'world',
      element_index: 'el_2',
      app: 'Slack',
    });
    expect(byName.get('select_text')).toEqual({
      element_index: 'el_2',
      selection: 'text',
      app: 'Slack',
    });

    const calledNames = new Set(recordedCalls.map((c) => c.name));
    for (const toolName of ALL_12_TOOLS) {
      expect(calledNames.has(toolName)).toBe(true);
    }

    await adapter.dispose();
    expect(closed).toBe(true);
  });

  it('auto-appends mcp subcommand on override and parses open-computer-use text list_apps lines', async () => {
    let spawnedCommand = '';
    let spawnedArgs: string[] = [];

    const adapter = new OpenComputerUseMcpAdapter(undefined, undefined, {
      managedClientFactory: async (command, args) => {
        spawnedCommand = command;
        spawnedArgs = args;
        return {
          pid: 777,
          listTools: async () => ({
            tools: ALL_12_TOOLS.map((name) => ({ name })),
          }),
          callTool: async () => ({
            content: [
              {
                type: 'text',
                text: 'Dia — company.thebrowser.dia [frontmost, running, uses=27]\nFinder — com.apple.finder [running]',
              },
            ],
          }),
          close: async () => {},
        };
      },
    });
    adapter.configure({
      mcpServerId: null,
      mcpCommandOverride: 'bunx open-computer-use',
    });

    const apps = await adapter.listApps();
    expect(spawnedCommand).toBe('bunx');
    expect(spawnedArgs).toEqual(['open-computer-use', 'mcp']);
    expect(apps).toEqual([
      { name: 'Dia', bundleId: 'company.thebrowser.dia', active: true },
      { name: 'Finder', bundleId: 'com.apple.finder', active: undefined },
    ]);

    await adapter.dispose();
  });

  it('enforces short timeout and honors AbortSignal immediately', async () => {
    const slowHandle: ManagedMcpClientHandle = {
      pid: 99,
      listTools: async () => ({ tools: [] }),
      callTool: async (_params, opts) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => resolve({ content: [{ type: 'text', text: 'too late' }] }), 5_000);
          opts?.signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
      close: async () => {},
    };

    const adapter = new OpenComputerUseMcpAdapter(undefined, undefined, {
      defaultActionTimeoutMs: 60,
      detectOcuCommand: async () => ({ command: 'ocu', args: [] }),
      managedClientFactory: async () => slowHandle,
    });

    const timedOut = await adapter.click({ x: 10, y: 10 });
    expect(timedOut.ok).toBe(false);
    expect(timedOut.error).toContain('timed out');

    const controller = new AbortController();
    const clickPromise = adapter.click({ x: 10, y: 10 }, { timeoutMs: 2_000, signal: controller.signal });
    setTimeout(() => controller.abort(new Error('user moved mouse')), 20);
    await expect(clickPromise).rejects.toThrow();

    await adapter.dispose();
  });

  it('surfaces Accessibility TCC failure in probeHealth even when list_apps succeeds', async () => {
    const adapter = new OpenComputerUseMcpAdapter(undefined, undefined, {
      detectOcuCommand: async () => ({
        command: 'bunx',
        args: ['open-computer-use', 'mcp'],
      }),
      managedClientFactory: async () => ({
        pid: 888,
        listTools: async () => ({
          tools: ALL_12_TOOLS.map((name) => ({ name })),
        }),
        callTool: async ({ name }) => {
          if (name === 'list_apps') {
            return {
              content: [{ type: 'text', text: 'Finder — com.apple.finder [running]' }],
            };
          }
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: 'Accessibility permission is required. Run open-computer-use doctor and grant access to Open Computer Use.',
              },
            ],
          };
        },
        close: async () => {},
      }),
    });

    const probe = await adapter.probeHealth();
    expect(probe.ok).toBe(false);
    expect(probe.error).toContain('Accessibility permission is required');
    await adapter.dispose();
  });

  it('parses real open-computer-use query matches JSON and indented get_app_state AX trees', async () => {
    const adapter = new OpenComputerUseMcpAdapter(undefined, undefined, {
      detectOcuCommand: async () => ({ command: 'bunx', args: ['open-computer-use', 'mcp'] }),
      managedClientFactory: async () => ({
        pid: 999,
        listTools: async () => ({ tools: ALL_12_TOOLS.map((name) => ({ name })) }),
        callTool: async ({ name }) => {
          if (name === 'query') {
            return {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    limit: 5,
                    matches: [{ bounds: { h: 18, w: 108, x: 45, y: 142 }, index: 1000004, role: 'AXStaticText', value: 'Downloads' }],
                  }),
                },
              ],
            };
          }
          return {
            content: [
              {
                type: 'text',
                text: 'App=com.apple.finder (pid 725)\nWindow: "Downloads", App: Finder.\n0 janela padrão Downloads ID: FinderWindow, Secondary Actions: Raise\n\t4 row Favoritos',
              },
              { type: 'image', data: 'PNG_DATA', mimeType: 'image/png' },
            ],
          };
        },
        close: async () => {},
      }),
    });

    const matches = await adapter.query({ app: 'Finder', text: 'Downloads' });
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ id: '1000004', role: 'AXStaticText', label: 'Downloads', bounds: { x: 45, y: 142, width: 108, height: 18 } });

    const state = await adapter.getAppState({ app: 'Finder', includeScreenshot: true });
    expect(state.bundleId).toBe('com.apple.finder');
    expect(state.windowTitle).toBe('Downloads');
    expect(state.elements).toHaveLength(2);
    expect(state.elements[1]).toMatchObject({ id: '4', role: 'row', label: 'Favoritos' });
    expect(state.screenshotBase64).toBe('PNG_DATA');

    await adapter.dispose();
  });

  it('prefers embedded LILKA_COMPUTER_USE_PATH helper first and appends mcp for lilka-computer-use overrides', async () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'lilka-ocu-helper-'));
    const fakeHelper = path.join(tempDir, process.platform === 'win32' ? 'lilka-computer-use.exe' : 'lilka-computer-use');
    writeFileSync(fakeHelper, '#!/bin/sh\n');
    const previous = process.env.LILKA_COMPUTER_USE_PATH;
    process.env.LILKA_COMPUTER_USE_PATH = fakeHelper;

    const launches: Array<{ command: string; args: string[] }> = [];
    const adapter = new OpenComputerUseMcpAdapter(undefined, undefined, {
      managedClientFactory: async (command, args) => {
        launches.push({ command, args });
        return {
          pid: 1234,
          listTools: async () => ({ tools: ALL_12_TOOLS.map((name) => ({ name })) }),
          callTool: async () => ({ content: [{ type: 'text', text: 'Finder — com.apple.finder [running]' }] }),
          close: async () => {},
        };
      },
    });

    try {
      await adapter.listApps();
      expect(launches[0]).toEqual({ command: fakeHelper, args: ['mcp'] });

      adapter.configure({ mcpServerId: null, mcpCommandOverride: '/custom/dir/lilka-computer-use' });
      await adapter.listApps();
      expect(launches[1]).toEqual({ command: '/custom/dir/lilka-computer-use', args: ['mcp'] });

      expect(buildManagedStdioEnv(fakeHelper, { PATH: '/usr/bin' })).toEqual({
        PATH: '/usr/bin',
        OPEN_COMPUTER_USE_DISABLE_APP_AGENT_PROXY: '1',
      });
      expect(buildManagedStdioEnv('/usr/local/bin/ocu', { PATH: '/usr/bin' })).toEqual({
        PATH: '/usr/bin',
      });
    } finally {
      await adapter.dispose();
      if (previous === undefined) delete process.env.LILKA_COMPUTER_USE_PATH;
      else process.env.LILKA_COMPUTER_USE_PATH = previous;
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
