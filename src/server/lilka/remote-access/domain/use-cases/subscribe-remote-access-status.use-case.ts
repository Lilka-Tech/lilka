import { Injectable } from '@nestjs/common';
import { RemoteAccessService } from '../services/remote-access.service';

@Injectable()
export class SubscribeRemoteAccessStatusUseCase {
  constructor(private readonly service: RemoteAccessService) {}

  execute() {
    return this.service.subscribeStatus();
  }
}
