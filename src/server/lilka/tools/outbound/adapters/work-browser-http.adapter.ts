import { readFileSync } from 'node:fs';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type WorkBrowserBridgeConfig,
  workBrowserBridgeConfigPath,
} from '@/server/lilka/tools/domain/contracts/work-browser-bridge-config';
import { workBrowserStreamJournal } from '@/server/lilka/tools/application/services/work-browser-stream-journal.context';
import { WorkBrowserPort } from '@/server/lilka/tools/domain/contracts/work-browser.port';

type BridgeResponse = { ok: true; data: unknown } | { ok: false; error: string; code?: string };

const BRIDGE_UNAVAILABLE_CODE = 'bridge_unavailable';

function workBrowserBridgeError(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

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
    if (!cfg) {
      throw workBrowserBridgeError(
        'Work Browser bridge is unavailable (requires Lilka desktop with an open project browser)',
        BRIDGE_UNAVAILABLE_CODE,
      );
    }

    let response: Response;
    try {
      response = await fetch(`http://${cfg.host}:${cfg.port}/work-browser`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-lilka-work-browser-token': cfg.token,
        },
        body: JSON.stringify(body),
        signal: abortSignal ?? AbortSignal.timeout(60_000),
      });
    } catch {
      throw workBrowserBridgeError('Work Browser bridge is unreachable', BRIDGE_UNAVAILABLE_CODE);
    }

    if (!response.ok) {
      throw workBrowserBridgeError(`Work Browser bridge HTTP ${response.status}`, BRIDGE_UNAVAILABLE_CODE);
    }

    const parsed = (await response.json()) as BridgeResponse;
    const command = typeof body.command === 'string' ? body.command : 'unknown';
    const projectId = typeof body.projectId === 'string' ? body.projectId : '';
    const tabId = typeof body.tabId === 'string' ? body.tabId : undefined;
    if (projectId) {
      await workBrowserStreamJournal.emitBridgeCommand({
        projectId,
        command,
        tabId,
        ok: parsed.ok,
        code: parsed.ok ? undefined : parsed.code,
      });
    }
    if (!parsed.ok) {
      throw workBrowserBridgeError(parsed.error || 'Work Browser command failed', parsed.code ?? 'execution_failed');
    }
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

  screenshot(projectId: string, options?: { tabId?: string; annotate?: boolean }) {
    return this.post<{ mimeType: string; dataUrl: string; annotated?: boolean }>({
      command: 'screenshot',
      projectId,
      tabId: options?.tabId,
      annotate: options?.annotate,
    });
  }

  snapshot(projectId: string, options?: { tabId?: string; interactive?: boolean; selector?: string; previousTree?: string }) {
    return this.post<{ tree: string; url: string; title: string; refs: string[]; diff?: string }>({
      command: 'snapshot',
      projectId,
      tabId: options?.tabId,
      interactive: options?.interactive,
      selector: options?.selector,
      previousTree: options?.previousTree,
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

  callPageTool(
    projectId: string,
    name: string,
    args: Record<string, unknown>,
    options?: { tabId?: string; confirm?: boolean },
  ) {
    return this.post({
      command: 'call_page_tool',
      projectId,
      tabId: options?.tabId,
      name,
      arguments: args,
      confirm: options?.confirm,
    });
  }
}
