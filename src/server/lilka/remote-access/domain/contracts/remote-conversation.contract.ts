export abstract class RemoteConversationContract {
  abstract sendMessage(conversationId: string, prompt: string): Promise<string>;
}
