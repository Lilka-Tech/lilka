import { readFileSync } from 'node:fs';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type WorkBrowserBridgeConfig,
  workBrowserBridgeConfigPath,
} from '@/server/lilka/tools/domain/contracts/work-browser-bridge-config';
import { WorkBrowserPort } from '@/server/lilka/tools/domain/contracts/work-browser.port';

type BridgeResponse = { ok: true; data: unknown } | { ok: false; error: string; code?: string };

@Injectable()
export class WorkBrowserHttpAdapter extends WorkBrowserPort {
  constructor(private readonly config: ConfigService) {
    super();
  }

  isAvailable(): boolean {
    return this.resolveConfig() !== null;
  }

  private resolveConfig(): WorkBrowserBridgeConfig | null {
    const host = this.config.get<string>('LILKA_WORK_BROWSER_HOST') ?? '127.0.0.1';
    const port = Number(this.config.get<number>('LILKA_WORK_BROWSER_PORT') ?? 0);
    const token = this.config.get<string>('LILKA_WORK_BROWSER_TOKEN') ?? '';
    if (port && token) return { host, port, token };

    try {
      const raw = readFileSync(workBrowserBridgeConfigPath(), 'utf8');
      const parsed = JSON.parse(raw) as Partial<WorkBrowserBridgeConfig>;
      if (parsed.port && parsed.token) {
        return { host: parsed.host ?? '127.0.0.1', port: parsed.port, token: parsed.token };
      }
    } catch {
      // Bridge unavailable outside desktop Electron.
    }
    return null;
  }

  private async post<T>(body: Record<string, unknown>, abortSignal?: AbortSignal): Promise<T> {
    const cfg = this.resolveConfig();
    if (!cfg) throw new Error('Work Browser bridge is unavailable (requires Lilka desktop with an open project browser)');

    const response = await fetch(`http://${cfg.host}:${cfg.port}/work-browser`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-lilka-work-browser-token': cfg.token,
      },
      body: JSON.stringify(body),
      signal: abortSignal ?? AbortSignal.timeout(60_000),
    });

    if (!response.ok) {
      throw new Error(`Work Browser bridge HTTP ${response.status}`);
    }

    const parsed = (await response.json()) as BridgeResponse;
    if (!parsed.ok) throw new Error(parsed.error || 'Work Browser command failed');
    return parsed.data as T;
  }

  listTabs(projectId: string) {
    return this.post<{ tabs: Array<{ tabId: string; url: string; title: string; active: boolean }> }>({ command: 'list_tabs', projectId });
  }

  openTab(projectId: string, url: string, activate?: boolean) {
    return this.post<{ accepted: boolean }>({ command: 'open_tab', projectId, url, activate });
  }

  focusTab(projectId: string, tabId: string) {
    return this.post<{ accepted: boolean }>({ command: 'focus_tab', projectId, tabId });
  }

  navigate(projectId: string, url: string, tabId?: string) {
    return this.post<{ url: string }>({ command: 'navigate', projectId, tabId, url });
  }

  screenshot(projectId: string, tabId?: string) {
    return this.post<{ mimeType: string; dataUrl: string }>({ command: 'screenshot', projectId, tabId });
  }

  snapshot(projectId: string, options?: { tabId?: string; interactive?: boolean }) {
    return this.post<{ tree: string; url: string; title: string }>({
      command: 'snapshot',
      projectId,
      tabId: options?.tabId,
      interactive: options?.interactive,
    });
  }

  click(projectId: string, ref: string, tabId?: string) {
    return this.post<{ clicked: string }>({ command: 'click', projectId, tabId, ref });
  }

  type(projectId: string, ref: string, text: string, options?: { tabId?: string; submit?: boolean }) {
    return this.post<{ typed: string }>({ command: 'type', projectId, tabId: options?.tabId, ref, text, submit: options?.submit });
  }

  listPageTools(projectId: string, tabId?: string) {
    return this.post({ command: 'list_page_tools', projectId, tabId });
  }

  callPageTool(projectId: string, name: string, args: Record<string, unknown>, tabId?: string) {
    return this.post({ command: 'call_page_tool', projectId, tabId, name, arguments: args });
  }
}
