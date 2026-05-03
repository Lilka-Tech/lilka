import { Injectable } from '@nestjs/common';
import type { SendTelegramTestMessage } from '../dtos/remote-access.dto';
import { RemoteAccessService } from '../services/remote-access.service';

@Injectable()
export class SendTelegramTestMessageUseCase {
  constructor(private readonly service: RemoteAccessService) {}

  execute(input: SendTelegramTestMessage) {
    return this.service.sendTelegramTestMessage(input);
  }
}
