export class RemoteAccessSettingsEntity {
  ngrokBinaryPath = 'ngrok';
  ngrokAuthToken: string | null = null;
  ngrokRegion: string | null = null;
  localPort = 3000;
  mobileAccessToken: string | null = null;
  telegramBotToken: string | null = null;
  telegramAllowedChatIds: string[] = [];
  telegramTargetConversationId: string | null = null;
  telegramPollingIntervalMs = 1500;
}
