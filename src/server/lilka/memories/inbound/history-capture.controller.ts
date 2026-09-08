import { timingSafeEqual } from 'node:crypto';
import { Body, Controller, Get, Headers, HttpException, Post, UnauthorizedException } from '@nestjs/common';
import { RouteConfig } from '@nestjs/platform-fastify';
import { CapturedHistorySchema, HistoryService } from '../domain/services/history.service';
import { HistoryCaptureCredentialService } from '../domain/services/history-capture-credential.service';
import { HistoryStorageBusyError, HistoryStorageCapacityError } from '../domain/services/history-private-storage.service';

@Controller('history-capture')
export class HistoryCaptureController {
  constructor(
    private readonly history: HistoryService,
    private readonly credentials: HistoryCaptureCredentialService,
  ) {}
  private async publish<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof HistoryStorageBusyError) {
        throw new HttpException(
          { statusCode: 503, code: 'HISTORY_STORAGE_BUSY', message: 'History storage is busy; pending capture was not acknowledged' },
          503,
        );
      }
      if (error instanceof HistoryStorageCapacityError) {
        throw new HttpException(
          { statusCode: 507, code: 'HISTORY_STORAGE_CAPACITY', message: 'History storage capacity exceeded; pending capture was not acknowledged' },
          507,
        );
      }
      throw error;
    }
  }
  private authorize(token?: string, origin?: string, fetchSite?: string): void {
    // The Electron main process uses native fetch without browser-origin headers.
    // A renderer/page must never become a capture principal, even with a leaked token.
    if (origin !== undefined || fetchSite !== undefined) throw new UnauthorizedException();
    const expected = this.credentials.token;
    if (
      !expected ||
      typeof token !== 'string' ||
      !token ||
      Buffer.byteLength(token) !== Buffer.byteLength(expected) ||
      !timingSafeEqual(Buffer.from(token), Buffer.from(expected))
    )
      throw new UnauthorizedException();
  }
  @Get('configuration')
  async configuration(@Headers('x-lilka-history-token') token?: string, @Headers('origin') origin?: string, @Headers('sec-fetch-site') fetchSite?: string) {
    this.authorize(token, origin, fetchSite);
    return this.history.setting();
  }
  @Post('events')
  @RouteConfig({ bodyLimit: 9 * 1024 * 1024 })
  async ingest(
    @Headers('x-lilka-history-token') token: string | undefined,
    @Body() body: unknown,
    @Headers('origin') origin?: string,
    @Headers('sec-fetch-site') fetchSite?: string,
  ) {
    this.authorize(token, origin, fetchSite);
    return this.publish(async () => this.history.ingest(CapturedHistorySchema.parse(body), await this.history.principal()));
  }
  @Post('status')
  @RouteConfig({ bodyLimit: 4096 })
  async status(
    @Headers('x-lilka-history-token') token: string | undefined,
    @Body() body: unknown,
    @Headers('origin') origin?: string,
    @Headers('sec-fetch-site') fetchSite?: string,
  ) {
    this.authorize(token, origin, fetchSite);
    return this.history.captureStatus(body);
  }
  @Post('receipts')
  @RouteConfig({ bodyLimit: 4096 })
  async receipt(
    @Headers('x-lilka-history-token') token: string | undefined,
    @Body() body: unknown,
    @Headers('origin') origin?: string,
    @Headers('sec-fetch-site') fetchSite?: string,
  ) {
    this.authorize(token, origin, fetchSite);
    return this.history.captureReceipt(body);
  }
  @Post('segments')
  @RouteConfig({ bodyLimit: 20 * 1024 * 1024 })
  async ingestSegment(
    @Headers('x-lilka-history-token') token: string | undefined,
    @Body() body: unknown,
    @Headers('origin') origin?: string,
    @Headers('sec-fetch-site') fetchSite?: string,
  ) {
    this.authorize(token, origin, fetchSite);
    return this.publish(async () => this.history.ingestSegment(body, await this.history.principal()));
  }
}
