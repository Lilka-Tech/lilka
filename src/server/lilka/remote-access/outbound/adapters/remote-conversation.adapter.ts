import { Injectable } from '@nestjs/common';
import { StreamAssistantReplyUseCase } from '@/server/lilka/conversations/domain/use-cases/stream-assistant-reply.use-case';
import { RemoteConversationContract } from '../../domain/contracts/remote-conversation.contract';

@Injectable()
export class RemoteConversationAdapter extends RemoteConversationContract {
  constructor(private readonly streamAssistantReplyUseCase: StreamAssistantReplyUseCase) {
    super();
  }

  async sendMessage(conversationId: string, prompt: string): Promise<string> {
    let accumulated = '';
    for await (const chunk of this.streamAssistantReplyUseCase.execute({ conversationId, userPrompt: prompt })) {
      const candidate = chunk as { type?: string; text?: string; textDelta?: string; delta?: string };
      if (candidate.type === 'text-delta') accumulated += candidate.text ?? candidate.textDelta ?? candidate.delta ?? '';
    }
    return accumulated.trim();
  }
}
