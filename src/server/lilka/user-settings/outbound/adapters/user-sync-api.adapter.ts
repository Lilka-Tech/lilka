import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { EnvAdapter } from '@/server/shared/modules/env/env.adapter';
import { HttpPort } from '@/server/shared/modules/http/http.port';
import { type RemotePreferences, UserSyncContract } from '../../domain/contracts/user-sync.contract';

@Injectable()
export class UserSyncApiAdapter extends UserSyncContract {
  constructor(
    @InjectPinoLogger(UserSyncApiAdapter.name)
    private readonly logger: PinoLogger,
    private readonly httpPort: HttpPort,
    private readonly env: EnvAdapter,
  ) {
    super();
  }

  async pullPreferences(): Promise<RemotePreferences | null> {
    try {
      const url = `${this.env.marketplaceUrl}/trpc/userRouter.getPreferences`;
      const [response, error] = await this.httpPort.get<{ result: { data: RemotePreferences } }>({ url });
      if (error || !response?.body?.result?.data) return null;
      return response.body.result.data;
    } catch (err) {
      this.logger.warn(`Pull preferences failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  async pushPreferences(prefs: RemotePreferences): Promise<void> {
    try {
      const url = `${this.env.marketplaceUrl}/trpc/userRouter.updatePreferences`;
      await this.httpPort.post({ url, body: prefs });
    } catch (err) {
      this.logger.warn(`Push preferences failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
