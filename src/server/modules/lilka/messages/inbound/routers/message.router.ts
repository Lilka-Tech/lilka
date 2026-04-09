import { Input, Router, Subscription } from 'nestjs-trpc';
import { MessageService } from '../../domain/services/message.service';
import { type StreamInput, SubscriptionStreamInput } from '../dtos/stream.dtos';

@Router()
export class MessageRouter {
  constructor(private readonly messageService: MessageService) {}

  @Subscription({
    input: SubscriptionStreamInput,
  })
  async *stream(@Input() data: StreamInput) {
    yield* this.messageService.generateStream(data);
  }
}
