import { Injectable } from '@nestjs/common';
import { type Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { HttpPort } from '@/server/shared/ports/http.port';
import {
  HttpFetchContract,
  type HttpFetchOptions,
  type HttpFetchResponse,
} from '../../domain/contracts/http-fetch.contract';

/**
 * Outbound adapter that fulfills {@link HttpFetchContract} by delegating to
 * the shared infrastructure {@link HttpPort}.
 *
 * HttpPort is JSON-oriented (it stringifies bodies and parses JSON responses
 * with a text fallback). This adapter bridges the tool's raw string/text
 * body contract to HttpPort's JSON-first shape:
 *  - Request body: attempts to JSON.parse the string body before passing it
 *    to HttpPort so the HttpPort's internal JSON.stringify round-trips
 *    correctly. If parse fails, the raw string is forwarded (HttpPort will
 *    then re-stringify; acceptable since most HTTP tool usage is JSON).
 *  - Response body: HttpPort parses JSON but falls back to text on parse
 *    failure, so we coerce to a string for the contract.
 */
@Injectable()
export class HttpFetchAdapter extends HttpFetchContract {
  constructor(private readonly httpPort: HttpPort) {
    super();
  }

  async fetch(options: HttpFetchOptions): Promise<Result<HttpFetchResponse>> {
    const { url, method = 'GET', headers, body, timeoutMs } = options;

    const parsedBody = body !== undefined ? this.tryParseJson(body) : undefined;

    const httpOptions = {
      url,
      body: parsedBody,
      headers,
      timeout: timeoutMs,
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
        return ResultHelper.fail(new Error(`Unsupported HTTP method: ${String(method)}`));
    }

    const [response, error] = result;
    if (error !== null || response === null) {
      return ResultHelper.fail(error ?? new Error('HTTP request failed'));
    }

    const responseBody =
      typeof response.body === 'string' ? response.body : JSON.stringify(response.body);

    return ResultHelper.ok({
      status: response.statusCode,
      body: responseBody,
    });
  }

  private tryParseJson(raw: string): unknown {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
}
