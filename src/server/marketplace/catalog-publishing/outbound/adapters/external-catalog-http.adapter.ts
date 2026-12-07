import { Injectable } from '@nestjs/common';
import { HttpPort } from '@/server/shared/modules/http/http.port';

const EXTERNAL_CATALOG_TIMEOUT_MS = 5_000;
const EXTERNAL_CATALOG_DOWNLOAD_TIMEOUT_MS = 60_000;
const EXTERNAL_CATALOG_USER_AGENT = 'Lilka-Catalog/1.0';
const ACCEPT_HEADER = 'Accept';
const USER_AGENT_HEADER = 'User-Agent';

@Injectable()
export class ExternalCatalogHttpAdapter {
  constructor(private readonly httpPort: HttpPort) {}

  async getJson<T>(url: string, query?: Record<string, string | number | boolean>): Promise<T | null> {
    const [response, error] = await this.httpPort.get<T>({
      url,
      query,
      timeout: EXTERNAL_CATALOG_TIMEOUT_MS,
      failureLogLevel: 'debug',
      responseType: 'json',
      headers: this.headers(),
    });

    if (error || !response || !this.isSuccess(response.statusCode)) {
      return null;
    }

    return response.body;
  }

  async getText(url: string): Promise<string | null> {
    const [response, error] = await this.httpPort.get<string>({
      url,
      timeout: EXTERNAL_CATALOG_TIMEOUT_MS,
      failureLogLevel: 'debug',
      responseType: 'text',
      headers: {
        [USER_AGENT_HEADER]: EXTERNAL_CATALOG_USER_AGENT,
        [ACCEPT_HEADER]: 'text/plain, text/markdown, */*',
      },
    });

    if (error || !response || !this.isSuccess(response.statusCode)) {
      return null;
    }

    const body = response.body;
    return typeof body === 'string' && body.trim().length > 0 ? body : null;
  }

  async downloadText(url: string): Promise<string | null> {
    const [response, error] = await this.httpPort.get<string>({
      url,
      timeout: EXTERNAL_CATALOG_DOWNLOAD_TIMEOUT_MS,
      failureLogLevel: 'debug',
      responseType: 'text',
      headers: {
        [USER_AGENT_HEADER]: EXTERNAL_CATALOG_USER_AGENT,
        [ACCEPT_HEADER]: 'text/plain, text/markdown, */*',
      },
    });

    if (error || !response || !this.isSuccess(response.statusCode)) {
      return null;
    }

    return response.body;
  }

  async getArrayBuffer(url: string): Promise<ArrayBuffer | null> {
    const [response, error] = await this.httpPort.get<ArrayBuffer>({
      url,
      timeout: EXTERNAL_CATALOG_DOWNLOAD_TIMEOUT_MS,
      failureLogLevel: 'debug',
      responseType: 'arrayBuffer',
      headers: {
        [USER_AGENT_HEADER]: EXTERNAL_CATALOG_USER_AGENT,
        [ACCEPT_HEADER]: '*/*',
      },
    });

    if (error || !response || !this.isSuccess(response.statusCode)) {
      return null;
    }

    return response.body;
  }

  private isSuccess(statusCode: number): boolean {
    return statusCode >= 200 && statusCode < 300;
  }

  private headers(): Record<string, string> {
    return {
      [ACCEPT_HEADER]: 'application/json',
      [USER_AGENT_HEADER]: EXTERNAL_CATALOG_USER_AGENT,
    };
  }
}
