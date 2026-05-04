import { RemoteAccessSettingsEntity } from '../entities/remote-access-settings.entity';
import { TunnelStatusEntity } from '../entities/remote-access-status.entity';

export abstract class TunnelProviderContract {
  abstract start(settings: RemoteAccessSettingsEntity): Promise<TunnelStatusEntity>;
  abstract stop(): Promise<TunnelStatusEntity>;
  abstract getStatus(): TunnelStatusEntity;
  abstract onStatusChange(listener: () => void): () => void;
}
