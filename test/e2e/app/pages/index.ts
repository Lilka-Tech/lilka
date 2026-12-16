import type { APIRequestContext, Page } from '@playwright/test';
import type {
  E2EHealthResponse,
  E2EModelEnqueueBatchRequest,
  E2EModelEnqueueRequest,
  E2EModelRequestsResponse,
  E2EResetRequest,
  E2ESeedRequest,
  E2ESeedResponse,
} from '../../../harnesses/e2e-app-server';
import { AppShellPage } from './app-shell.page';
import { ChatPage } from './chat.page';
import { ConsoleSettingsPage } from './console-settings.page';
import { HarnessPage } from './harness.page';
import { LinesPage } from './lines.page';
import { WorkPage } from './work.page';

export type {
  E2ECapturedModelRequest,
  E2EHealthResponse,
  E2EModelEnqueueBatchRequest,
  E2EModelEnqueueRequest,
  E2EModelRequestsResponse,
  E2EModelToolCallInput,
  E2EResetRequest,
  E2ESeedAcpProviderInput,
  E2ESeedAgentInput,
  E2ESeedLineInput,
  E2ESeedLineResult,
  E2ESeedLineStepInput,
  E2ESeedModelInput,
  E2ESeedProjectInput,
  E2ESeedProviderInput,
  E2ESeedRequest,
  E2ESeedResponse,
  E2ESeedUserSettingsInput,
} from '../../../harnesses/e2e-app-server';
export { AppShellPage, type HubConsoleSection, type HubSettingsSection } from './app-shell.page';
export { ChatPage, type SendMessageOptions, type WaitForStreamOptions } from './chat.page';
export { ConsoleSettingsPage, type CreateProviderFormInput } from './console-settings.page';
export { HarnessPage, type HarnessSectionId } from './harness.page';
export { type LineEditorSection, LinesPage } from './lines.page';
export { WorkPage, type WorkSidePanelView } from './work.page';

export interface E2EResetResponse {
  ok: true;
  seeded?: E2ESeedResponse;
}

export interface E2EModelEnqueueResponse {
  ok: true;
  enqueuedIds: string[];
  pendingQueue: number;
}

export interface E2EModelReleaseResponse {
  ok: true;
  barrierId: string;
  activeFixtures: number;
}

export interface E2EControlClientOptions {
  /** Base URL of the unified E2E server (Vite or API origin). Defaults to `http://127.0.0.1:${LILKA_E2E_PORT ?? 5180}`. */
  baseUrl?: string;
  /** Optional Playwright `APIRequestContext` (uses native `fetch` when omitted). */
  request?: APIRequestContext;
}

/**
 * Typed client for the unified E2E server control endpoints (`/__e2e/*`).
 * Works with either Playwright's `request` fixture or standalone `fetch`.
 */
export class E2EControlClient {
  private readonly baseUrl: string;
  private readonly apiRequest?: APIRequestContext;

  constructor(options: E2EControlClientOptions = {}) {
    const defaultPort = process.env.LILKA_E2E_PORT ?? '5180';
    this.baseUrl = (options.baseUrl ?? `http://127.0.0.1:${defaultPort}`).replace(/\/+$/, '');
    this.apiRequest = options.request;
  }

  async health(): Promise<E2EHealthResponse> {
    return this.getJson<E2EHealthResponse>('/__e2e/health');
  }

  async reset(options: E2EResetRequest = {}): Promise<E2EResetResponse> {
    return this.postJson<E2EResetResponse>('/__e2e/reset', options);
  }

  async seed(payload: E2ESeedRequest): Promise<E2ESeedResponse> {
    return this.postJson<E2ESeedResponse>('/__e2e/seed', payload);
  }

  async enqueueModel(turnOrBatch: E2EModelEnqueueRequest | E2EModelEnqueueRequest[] | E2EModelEnqueueBatchRequest): Promise<E2EModelEnqueueResponse> {
    const body = Array.isArray(turnOrBatch) ? { turns: turnOrBatch } : turnOrBatch;
    return this.postJson<E2EModelEnqueueResponse>('/__e2e/model/enqueue', body);
  }

  async releaseBarrier(barrierId: string): Promise<E2EModelReleaseResponse> {
    return this.postJson<E2EModelReleaseResponse>('/__e2e/model/release', { barrierId });
  }

  async getModelRequests(): Promise<E2EModelRequestsResponse> {
    return this.getJson<E2EModelRequestsResponse>('/__e2e/model/requests');
  }

  private async getJson<T>(pathname: string): Promise<T> {
    const url = `${this.baseUrl}${pathname}`;
    if (this.apiRequest) {
      const response = await this.apiRequest.get(url);
      if (!response.ok()) {
        throw new Error(`GET ${pathname} failed (${response.status()}): ${await response.text()}`);
      }
      return (await response.json()) as T;
    }
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`GET ${pathname} failed (${response.status}): ${await response.text()}`);
    }
    return (await response.json()) as T;
  }

  private async postJson<T>(pathname: string, body: unknown): Promise<T> {
    const url = `${this.baseUrl}${pathname}`;
    if (this.apiRequest) {
      const response = await this.apiRequest.post(url, { data: body });
      if (!response.ok()) {
        throw new Error(`POST ${pathname} failed (${response.status()}): ${await response.text()}`);
      }
      return (await response.json()) as T;
    }
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`POST ${pathname} failed (${response.status}): ${await response.text()}`);
    }
    return (await response.json()) as T;
  }
}

export interface LilkaPageObjects {
  appShell: AppShellPage;
  chat: ChatPage;
  work: WorkPage;
  harness: HarnessPage;
  lines: LinesPage;
  consoleSettings: ConsoleSettingsPage;
}

export function createPageObjects(page: Page): LilkaPageObjects {
  return {
    appShell: new AppShellPage(page),
    chat: new ChatPage(page),
    work: new WorkPage(page),
    harness: new HarnessPage(page),
    lines: new LinesPage(page),
    consoleSettings: new ConsoleSettingsPage(page),
  };
}
