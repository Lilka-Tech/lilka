import { Injectable } from '@nestjs/common';
import { RemoteAccessService } from '../services/remote-access.service';

@Injectable()
export class GetRemoteAccessSettingsUseCase {
  constructor(private readonly service: RemoteAccessService) {}

  execute() {
    return this.service.getSettings();
  }
}
