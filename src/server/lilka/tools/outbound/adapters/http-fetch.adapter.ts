import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { HttpPort } from '@/server/shared/ports/http.port';
import type { Result } from '@/server/shared/types/result-helper.type';
import { HttpFetchContract } from '../../domain/contracts/http-fetch.contract';
import type { HttpFetchOptions, HttpFetchResponse } from '../../domain/dtos/tool.dto';

@Injectable()
export class HttpFetchAdapter implements HttpFetchContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly httpPort: HttpPort,
  ) {}

  async fetch(options: HttpFetchOptions, abortSignal?: AbortSignal): Promise<Result<HttpFetchResponse>> {
    const { url, method = 'GET', headers, body, timeoutMs } = options;

    this.logger.info(`url=${url} method=${method}`);
    try {
      const parsedBody = body !== undefined ? this.tryParseJson(body) : undefined;

      const httpOptions = {
        url,
        body: parsedBody,
        headers,
        timeout: timeoutMs,
        signal: abortSignal,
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
          this.logger.info(`completed (unsupported method)`);
          return ResultHelper.fail(new Error(`Unsupported HTTP method: ${String(method)}`));
      }

      const [response, error] = result;
      if (error !== null || response === null) {
        this.logger.info(`completed (error)`);
        return ResultHelper.fail(error ?? new Error('HTTP request failed'));
      }

      const responseBody = typeof response.body === 'string' ? response.body : JSON.stringify(response.body);

      this.logger.info(`completed`);
      return ResultHelper.ok({
        status: response.statusCode,
        body: responseBody,
      });
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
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
