import { Injectable } from '@nestjs/common';
import { RemoteAccessService } from '../services/remote-access.service';

@Injectable()
export class StopTelegramBotUseCase {
  constructor(private readonly service: RemoteAccessService) {}

  execute() {
    return this.service.stopTelegramBot();
  }
}
