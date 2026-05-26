import { Input, Options, type ProcedureOptions, Router, Subscription } from 'nestjs-trpc';
import { LspEntity } from '../../domain/entities/lsp.entity';
import { SubscribeLspMessagesUseCase } from '../../domain/use-cases/subscribe-lsp-messages.use-case';
import { LspMessageResponseSchema, SubscribeLspSchema } from '../dtos/lsp.dto';

@Router()
export class LspRouter {
  constructor(private readonly subscribeLspMessagesUseCase: SubscribeLspMessagesUseCase) {}

  @Subscription({ input: SubscribeLspSchema, output: LspMessageResponseSchema })
  async *subscribeLsp(@Input() data: { rootPath: string; languageId: string }, @Options() options: ProcedureOptions) {
    yield* this.subscribeLspMessagesUseCase.execute(LspEntity.subscription(data.rootPath, data.languageId), options.signal);
  }
}
