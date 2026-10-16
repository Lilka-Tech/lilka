import { describe, expect, it } from 'bun:test';
import { WorkBrowserPort } from '@/server/lilka/tools/domain/contracts/work-browser.port';
import {
  workBrowserBridgeUnavailable,
  wrapWorkBrowserError,
} from '@/server/lilka/tools/outbound/tools/system/work-browser/work-browser-tool-result';
import { WORK_BROWSER_ACTUATION_TOOLS, WORK_BROWSER_READ_TOOLS } from '@/server/lilka/tools/outbound/tools/system/work-browser/work-browser.constants';
import { WorkBrowserToolsProvider } from '@/server/lilka/tools/outbound/tools/system/work-browser/work-browser.tools';

class UnavailableWorkBrowserPort extends WorkBrowserPort {
  isAvailable() {
    return false;
  }

  listTabs = async () => ({ tabs: [] });
  openTab = async () => ({ accepted: true });
  focusTab = async () => ({ accepted: true });
  navigate = async () => ({ url: '' });
  screenshot = async () => ({ mimeType: 'image/png', dataUrl: '' });
  snapshot = async () => ({ tree: '', url: '', title: '', refs: [] });
  click = async () => ({ clicked: '' });
  type = async () => ({ typed: '' });
  listPageTools = async () => ({});
  callPageTool = async () => ({});
}

describe('WorkBrowserToolsProvider', () => {
  it('marks read tools readOnly and leaves actuation tools unset', () => {
    const tools = new WorkBrowserToolsProvider(new UnavailableWorkBrowserPort()).build();
    for (const name of WORK_BROWSER_READ_TOOLS) {
      expect(tools[name]?.readOnly).toBe(true);
    }
    for (const name of WORK_BROWSER_ACTUATION_TOOLS) {
      expect(tools[name]?.readOnly).toBeUndefined();
    }
  });

  it('returns bridge_unavailable when the port is not available', async () => {
    const tools = new WorkBrowserToolsProvider(new UnavailableWorkBrowserPort()).build();
    const result = await tools.work_browser_list_tabs.execute!({}, undefined, { projectId: 'project-a' });

    expect(result).toEqual(workBrowserBridgeUnavailable());
  });

  it('wrapWorkBrowserError normalizes adapter bridge errors', () => {
    const err = Object.assign(new Error('[bridge_unavailable] Work Browser bridge is unavailable'), { code: 'bridge_unavailable' });
    expect(wrapWorkBrowserError(err)).toEqual(workBrowserBridgeUnavailable());
  });
});
