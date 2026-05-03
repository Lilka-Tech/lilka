import { z } from 'zod';

export const RemoteAccessSettingsSchema = z.object({
  ngrokBinaryPath: z.string().min(1),
  ngrokAuthToken: z.string().min(1).nullable(),
  ngrokRegion: z.string().min(1).nullable(),
  localPort: z.number().int().min(1).max(65535),
  mobileAccessToken: z.string().min(1).nullable(),
  telegramBotToken: z.string().min(1).nullable(),
  telegramAllowedChatIds: z.array(z.string().min(1)),
  telegramTargetConversationId: z.string().uuid().nullable(),
  telegramPollingIntervalMs: z.number().int().min(500).max(30_000),
});

export const UpdateRemoteAccessSettingsInput = RemoteAccessSettingsSchema.partial();

export const TunnelStatusSchema = z.object({
  provider: z.literal('ngrok'),
  running: z.boolean(),
  publicUrl: z.string().url().nullable(),
  localUrl: z.string().url().nullable(),
  startedAt: z.date().nullable(),
  lastError: z.string().nullable(),
});

export const TelegramBotStatusSchema = z.object({
  running: z.boolean(),
  lastError: z.string().nullable(),
  lastUpdateId: z.number().nullable(),
  startedAt: z.date().nullable(),
});

export const RemoteAccessStatusSchema = z.object({
  tunnel: TunnelStatusSchema,
  telegram: TelegramBotStatusSchema,
});

export const SendTelegramTestMessageInput = z.object({
  chatId: z.string().min(1),
  text: z.string().min(1).max(4000),
});

export const RemoteAccessSuccessSchema = z.object({
  success: z.boolean(),
});

export type RemoteAccessSettings = z.infer<typeof RemoteAccessSettingsSchema>;
export type UpdateRemoteAccessSettings = z.infer<typeof UpdateRemoteAccessSettingsInput>;
export type RemoteAccessStatus = z.infer<typeof RemoteAccessStatusSchema>;
export type SendTelegramTestMessage = z.infer<typeof SendTelegramTestMessageInput>;
