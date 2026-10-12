import { Injectable } from '@nestjs/common';
import { WorkBrowserPort } from '@/server/lilka/tools/domain/contracts/work-browser.port';
import { WORK_BROWSER_TOOL_GROUP, type ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';

function requireProjectId(scope?: { projectId?: string | null }, args?: { __activeProjectId?: string | null }): string {
  const projectId = args?.__activeProjectId ?? scope?.projectId ?? null;
  if (!projectId || !String(projectId).trim()) {
    throw new Error('Work Browser tools require an active project workspace');
  }
  return String(projectId).trim();
}

@Injectable()
export class WorkBrowserToolsProvider {
  constructor(private readonly workBrowser: WorkBrowserPort) {}

  build(): Record<string, ToolDefinition> {
    const browser = this.workBrowser;
    const guard = () => {
      if (!browser.isAvailable()) {
        throw new Error('Work Browser bridge is unavailable. Open Lilka desktop and load the project browser panel at least once.');
      }
    };

    const projectProps = {
      tabId: { type: 'string', description: 'Optional browser tab id from work_browser_list_tabs. Defaults to the active tab.' },
    };

    return {
      work_browser_list_tabs: {
        name: 'work_browser_list_tabs',
        description:
          'List tabs in the project-scoped Lilka Work Browser (same cookies/session as the user). Use before navigating or reading a specific page.',
        group: WORK_BROWSER_TOOL_GROUP,
        readOnly: true,
        parametersSchema: { type: 'object', properties: {} },
        execute: async (_args: Record<string, unknown>, _signal, scope) => {
          guard();
          const projectId = requireProjectId(scope, _args as { __activeProjectId?: string });
          return browser.listTabs(projectId);
        },
      },
      work_browser_open_tab: {
        name: 'work_browser_open_tab',
        description: 'Open a URL in a new Work Browser tab for the active project.',
        group: WORK_BROWSER_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'Absolute http(s) URL to open.' },
            activate: { type: 'boolean', description: 'Whether to focus the new tab. Default true.' },
          },
          required: ['url'],
        },
        execute: async (args: { url: string; activate?: boolean; __activeProjectId?: string }, _signal, scope) => {
          guard();
          const projectId = requireProjectId(scope, args);
          return browser.openTab(projectId, args.url, args.activate !== false);
        },
      },
      work_browser_navigate: {
        name: 'work_browser_navigate',
        description: 'Navigate an existing Work Browser tab to a URL.',
        group: WORK_BROWSER_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            url: { type: 'string', description: 'Absolute http(s) URL.' },
            ...projectProps,
          },
          required: ['url'],
        },
        execute: async (args: { url: string; tabId?: string; __activeProjectId?: string }, _signal, scope) => {
          guard();
          const projectId = requireProjectId(scope, args);
          return browser.navigate(projectId, args.url, args.tabId);
        },
      },
      work_browser_snapshot: {
        name: 'work_browser_snapshot',
        description:
          'Read the page through a compact accessibility tree with stable ref ids (e1, e2, …). Prefer interactive=true first. Take a fresh snapshot after each action; refs invalidate after navigation.',
        group: WORK_BROWSER_TOOL_GROUP,
        readOnly: true,
        parametersSchema: {
          type: 'object',
          properties: {
            interactive: { type: 'boolean', description: 'When true, list mostly interactive elements only.' },
            ...projectProps,
          },
        },
        execute: async (args: { tabId?: string; interactive?: boolean; __activeProjectId?: string }, _signal, scope) => {
          guard();
          const projectId = requireProjectId(scope, args);
          return browser.snapshot(projectId, { tabId: args.tabId, interactive: args.interactive });
        },
      },
      work_browser_screenshot: {
        name: 'work_browser_screenshot',
        description: 'Capture a PNG screenshot of the Work Browser tab for visual verification.',
        group: WORK_BROWSER_TOOL_GROUP,
        readOnly: true,
        parametersSchema: { type: 'object', properties: { ...projectProps } },
        execute: async (args: { tabId?: string; __activeProjectId?: string }, _signal, scope) => {
          guard();
          const projectId = requireProjectId(scope, args);
          return browser.screenshot(projectId, args.tabId);
        },
        toModelOutput: ({ output }) => {
          const data = output as { mimeType?: string; dataUrl?: string };
          if (!data?.dataUrl?.startsWith('data:image/')) return { type: 'text', value: JSON.stringify(output) };
          return { type: 'content', value: [{ type: 'image', data: data.dataUrl.split(',')[1] ?? '', mimeType: 'image/png' }] };
        },
      },
      work_browser_click: {
        name: 'work_browser_click',
        description: 'Click an element by ref id from work_browser_snapshot (e.g. e12).',
        group: WORK_BROWSER_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: { ref: { type: 'string' }, ...projectProps },
          required: ['ref'],
        },
        execute: async (args: { ref: string; tabId?: string; __activeProjectId?: string }, _signal, scope) => {
          guard();
          const projectId = requireProjectId(scope, args);
          return browser.click(projectId, args.ref, args.tabId);
        },
      },
      work_browser_type: {
        name: 'work_browser_type',
        description: 'Set text on an input-like element by ref id. Optionally submit the owning form.',
        group: WORK_BROWSER_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            ref: { type: 'string' },
            text: { type: 'string' },
            submit: { type: 'boolean' },
            ...projectProps,
          },
          required: ['ref', 'text'],
        },
        execute: async (args: { ref: string; text: string; submit?: boolean; tabId?: string; __activeProjectId?: string }, _signal, scope) => {
          guard();
          const projectId = requireProjectId(scope, args);
          return browser.type(projectId, args.ref, args.text, { tabId: args.tabId, submit: args.submit });
        },
      },
      work_browser_list_page_tools: {
        name: 'work_browser_list_page_tools',
        description:
          'List WebMCP tools exposed by the current page (navigator.modelContext). Prefer these structured tools when present before free-form DOM interaction.',
        group: WORK_BROWSER_TOOL_GROUP,
        readOnly: true,
        parametersSchema: { type: 'object', properties: { ...projectProps } },
        execute: async (args: { tabId?: string; __activeProjectId?: string }, _signal, scope) => {
          guard();
          const projectId = requireProjectId(scope, args);
          return browser.listPageTools(projectId, args.tabId);
        },
      },
      work_browser_call_page_tool: {
        name: 'work_browser_call_page_tool',
        description: 'Invoke a WebMCP tool registered on the active page by name with JSON arguments.',
        group: WORK_BROWSER_TOOL_GROUP,
        parametersSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Tool name from work_browser_list_page_tools.' },
            arguments: { type: 'object', description: 'Arguments matching the tool input schema.' },
            ...projectProps,
          },
          required: ['name'],
        },
        execute: async (
          args: { name: string; arguments?: Record<string, unknown>; tabId?: string; __activeProjectId?: string },
          _signal,
          scope,
        ) => {
          guard();
          const projectId = requireProjectId(scope, args);
          return browser.callPageTool(projectId, args.name, args.arguments ?? {}, args.tabId);
        },
      },
    };
  }
}
