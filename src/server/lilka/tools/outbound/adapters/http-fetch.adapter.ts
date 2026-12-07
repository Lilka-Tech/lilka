import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { HttpPort } from '@/server/shared/modules/http/http.port';
import type { Result } from '@/server/shared/types/result-helper.type';
import { HttpFetchContract } from '../../domain/contracts/http-fetch.contract';
import type { HttpFetchOptions, HttpFetchResponse } from '../../domain/types/tool.types';

@Injectable()
export class HttpFetchAdapter implements HttpFetchContract {
  constructor(
    @InjectPinoLogger(HttpFetchAdapter.name)
    private readonly logger: PinoLogger,
    private readonly httpPort: HttpPort,
  ) {}

  async fetch(options: HttpFetchOptions, abortSignal?: AbortSignal): Promise<Result<HttpFetchResponse>> {
    const { url, method = 'GET', headers, body, timeoutMs, assertPublicDestination } = options;

    this.logger.info(`url=${url} method=${method}`);
    try {
      const parsedBody = body !== undefined ? this.tryParseJson(body) : undefined;

      const httpOptions = {
        url,
        body: parsedBody,
        headers,
        timeout: timeoutMs,
        signal: abortSignal,
        assertPublicDestination,
      };

      let result: Awaited<ReturnType<HttpPort['get']>>;

      switch (method) {
        case 'GET':
          result = await this.httpPort.get(httpOptions);
          break;
        case 'POST':
          result = await this.httpPort.post(httpOptions);
          break;
        case 'PUT':
          result = await this.httpPort.put(httpOptions);
          break;
        case 'PATCH':
          result = await this.httpPort.patch(httpOptions);
          break;
        case 'DELETE':
          result = await this.httpPort.delete(httpOptions);
          break;
        default:
          this.logger.debug(`completed (unsupported method)`);
          return [null, new Error(`Unsupported HTTP method: ${String(method)}`)];
      }

      const [response, error] = result;
      if (error !== null || response === null) {
        this.logger.debug(`completed (error)`);
        return [null, error ?? new Error('HTTP request failed')];
      }

      const responseBody = typeof response.body === 'string' ? response.body : JSON.stringify(response.body);

      this.logger.debug(`completed`);
      return [
        {
          status: response.statusCode,
          body: responseBody,
        },
        null,
      ];
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return [null, error];
    }
  }

  private tryParseJson(raw: string): unknown {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
}
