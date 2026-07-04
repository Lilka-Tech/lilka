import { Injectable } from '@nestjs/common';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { BrowserService } from '@/server/lilka/browser/browser.service';

@Injectable()
export class BrowserToolsProvider {
  constructor(private readonly browserService: BrowserService) {}

  build(): Record<string, ToolDefinition> {
    const tools = {
      browser_list_tabs: this.listTabs(),
      browser_new_tab: this.newTab(),
      browser_close_tab: this.closeTab(),
      browser_navigate: this.navigate(),
      browser_click: this.click(),
      browser_type: this.type(),
      browser_scroll: this.scroll(),
      browser_get_html: this.getHtml(),
      browser_screenshot: this.screenshot(),
      browser_render_html: this.renderHtml(),
    };

    for (const tool of Object.values(tools)) {
      tool.group = 'system_browser';
    }

    return tools;
  }

  private listTabs(): ToolDefinition {
    return {
      name: 'browser_list_tabs',
      description: 'List all open tabs in the built-in browser showing their IDs, titles, and URLs.',
      group: 'system',
      parametersSchema: { type: 'object', properties: {} },
      execute: async () => {
        return this.browserService.executeCommand('browser_list_tabs');
      },
    };
  }

  private newTab(): ToolDefinition {
    return {
      name: 'browser_new_tab',
      description: 'Open a new tab in the built-in browser with a specified URL.',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'The initial URL to open in the new tab.' },
        },
        required: ['url'],
      },
      execute: async (args: { url: string }) => {
        return this.browserService.executeCommand('browser_new_tab', args);
      },
    };
  }

  private closeTab(): ToolDefinition {
    return {
      name: 'browser_close_tab',
      description: 'Close an open tab by its ID.',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {
          tabId: { type: 'string', description: 'The ID of the tab to close.' },
        },
        required: ['tabId'],
      },
      execute: async (args: { tabId: string }) => {
        return this.browserService.executeCommand('browser_close_tab', args);
      },
    };
  }

  private navigate(): ToolDefinition {
    return {
      name: 'browser_navigate',
      description: 'Navigate the active tab to a new URL.',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'The destination URL (must include http:// or https://).' },
        },
        required: ['url'],
      },
      execute: async (args: { url: string }) => {
        return this.browserService.executeCommand('browser_navigate', args);
      },
    };
  }

  private click(): ToolDefinition {
    return {
      name: 'browser_click',
      description: 'Click an element in the active page using a CSS selector.',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {
          selector: { type: 'string', description: 'The CSS selector of the element to click (e.g. "button.submit").' },
        },
        required: ['selector'],
      },
      execute: async (args: { selector: string }) => {
        return this.browserService.executeCommand('browser_click', args);
      },
    };
  }

  private type(): ToolDefinition {
    return {
      name: 'browser_type',
      description: 'Type text into an input element in the active page using a CSS selector.',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {
          selector: { type: 'string', description: 'The CSS selector of the input field.' },
          text: { type: 'string', description: 'The text to type.' },
        },
        required: ['selector', 'text'],
      },
      execute: async (args: { selector: string; text: string }) => {
        return this.browserService.executeCommand('browser_type', args);
      },
    };
  }

  private scroll(): ToolDefinition {
    return {
      name: 'browser_scroll',
      description: 'Scroll the active page up or down, or to a specific element.',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {
          direction: { type: 'string', enum: ['up', 'down'], description: 'The scroll direction.' },
          selector: { type: 'string', description: 'Optional. Scroll this specific element into view.' },
        },
        required: ['direction'],
      },
      execute: async (args: { direction: 'up' | 'down'; selector?: string }) => {
        return this.browserService.executeCommand('browser_scroll', args);
      },
    };
  }

  private getHtml(): ToolDefinition {
    return {
      name: 'browser_get_html',
      description: 'Get the full outer HTML content of the active page.',
      group: 'system',
      parametersSchema: { type: 'object', properties: {} },
      execute: async () => {
        return this.browserService.executeCommand('browser_get_html');
      },
    };
  }

  private screenshot(): ToolDefinition {
    return {
      name: 'browser_screenshot',
      description: 'Capture a screenshot of the active browser tab. Returns base64-encoded PNG image data.',
      group: 'system',
      parametersSchema: { type: 'object', properties: {} },
      execute: async () => {
        const base64Data = (await this.browserService.executeCommand('browser_screenshot')) as string;
        // Strip data:image/png;base64, prefix
        const rawBase64 = base64Data.replace(/^data:image\/png;base64,/, '');
        return {
          type: 'image',
          mimeType: 'image/png',
          data: rawBase64,
        };
      },
      toModelOutput: ({ output }: { toolCallId: string; input: unknown; output: unknown }) => {
        const result = output as { type: string; mimeType: string; data: string };
        return {
          type: 'content',
          value: [{ type: 'file-data', data: result.data, mediaType: result.mimeType }],
        };
      },
    };
  }

  private renderHtml(): ToolDefinition {
    return {
      name: 'browser_render_html',
      description: 'Render custom HTML content directly in the browser. Useful for creating and displaying summaries, presentations, interactive reports, and custom documents for the user.',
      group: 'system',
      parametersSchema: {
        type: 'object',
        properties: {
          html: { type: 'string', description: 'The raw HTML code containing CSS/JS to be rendered and displayed.' },
          title: { type: 'string', description: 'Optional. The title to show on the new browser tab.' },
        },
        required: ['html'],
      },
      execute: async (args: { html: string; title?: string }) => {
        return this.browserService.executeCommand('browser_render_html', args);
      },
    };
  }
}
