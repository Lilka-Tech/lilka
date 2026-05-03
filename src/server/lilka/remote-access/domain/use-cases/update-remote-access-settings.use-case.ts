import { Injectable } from '@nestjs/common';
import type { UpdateRemoteAccessSettings } from '../dtos/remote-access.dto';
import { RemoteAccessService } from '../services/remote-access.service';

@Injectable()
export class UpdateRemoteAccessSettingsUseCase {
  constructor(private readonly service: RemoteAccessService) {}

  execute(input: UpdateRemoteAccessSettings) {
    return this.service.updateSettings(input);
  }
}
