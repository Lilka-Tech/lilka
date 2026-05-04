import { Injectable, RequestMethod } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { type Dispatcher, request } from 'undici';
import { ResultHelper } from '../helpers/result.helper';
import { HttpRequestOptions, HttpResponse } from '../types/http-port.type';
import { Result } from '../types/result-helper.type';

@Injectable()
export class HttpPort {
  constructor(private readonly logger: PinoLogger) {}

  async get<T>(options: HttpRequestOptions): Promise<Result<HttpResponse<T>>> {
    return this.makeRequest<T>(RequestMethod.GET, options);
  }

  async post<T>(options: HttpRequestOptions): Promise<Result<HttpResponse<T>>> {
    return this.makeRequest<T>(RequestMethod.POST, options);
  }

  async put<T>(options: HttpRequestOptions): Promise<Result<HttpResponse<T>>> {
    return this.makeRequest<T>(RequestMethod.PUT, options);
  }

  async patch<T>(options: HttpRequestOptions): Promise<Result<HttpResponse<T>>> {
    return this.makeRequest<T>(RequestMethod.PATCH, options);
  }

  async delete<T>(options: HttpRequestOptions): Promise<Result<HttpResponse<T>>> {
    return this.makeRequest<T>(RequestMethod.DELETE, options);
  }

  private async makeRequest<T>(method: RequestMethod, options: HttpRequestOptions): Promise<Result<HttpResponse<T>>> {
    const { url, body, headers, query, timeout, failureLogLevel = 'error' } = options;

    const urlWithQuery = this.buildUrlWithQuery(url, query);
    const signal = timeout ? AbortSignal.timeout(timeout) : undefined;

    this.logger.debug({ urlWithQuery, body, headers, query, timeout }, 'HTTP request');

    const [response, error] = await ResultHelper.execute(() =>
      request(urlWithQuery, {
        method: RequestMethod[method],
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
        signal,
      }),
    );

    if (error || !response) {
      this.logger[failureLogLevel]({ error, urlWithQuery }, 'HTTP request failed');
      return [null, error || new Error('HTTP request failed')];
    }

    const responseBody = await this.parseResponseBody<T>(response);

    this.logger.debug({ statusCode: response.statusCode, body: responseBody }, 'HTTP response');

    return [
      {
        statusCode: response.statusCode,
        headers: response.headers as Record<string, string | string[] | undefined>,
        body: responseBody,
      },
      null,
    ];
  }

  private buildUrlWithQuery(baseUrl: string, query?: Record<string, string | number | boolean>): string {
    if (!query || Object.keys(query).length === 0) {
      return baseUrl;
    }

    const url = new URL(baseUrl);
    for (const [key, value] of Object.entries(query)) {
      url.searchParams.append(key, String(value));
    }

    return url.toString();
  }

  private async parseResponseBody<T>(response: Dispatcher.ResponseData): Promise<T> {
    try {
      return (await response.body.json()) as T;
    } catch {
      return (await response.body.text()) as T;
    }
  }
}
