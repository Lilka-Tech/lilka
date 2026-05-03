export type TunnelProviderName = 'ngrok';

export class TunnelStatusEntity {
  provider: TunnelProviderName = 'ngrok';
  running = false;
  publicUrl: string | null = null;
  localUrl: string | null = null;
  startedAt: Date | null = null;
  lastError: string | null = null;
}

export class TelegramBotStatusEntity {
  running = false;
  lastError: string | null = null;
  lastUpdateId: number | null = null;
  startedAt: Date | null = null;
}

export class RemoteAccessStatusEntity {
  tunnel = new TunnelStatusEntity();
  telegram = new TelegramBotStatusEntity();
}
