import { z } from 'zod';

const LILKA_APP_URL_ENV = 'VITE_LILKA_APP_URL';
const LILKA_API_URL_ENV = 'VITE_LILKA_API_URL';
const LILKA_DOWNLOAD_URL_ENV = 'VITE_LILKA_DOWNLOAD_URL';
const LILKA_WINDOWS_DOWNLOAD_URL_ENV = 'VITE_LILKA_WINDOWS_DOWNLOAD_URL';
const LILKA_LINUX_DOWNLOAD_URL_ENV = 'VITE_LILKA_LINUX_DOWNLOAD_URL';

const DEFAULT_API_URL = 'http://127.0.0.1:3001';
const DEFAULT_DOWNLOAD_URL = 'https://github.com/Lilka-Tech/lilka/releases/latest/download/Lilka-mac-arm64.dmg';
const DEFAULT_WINDOWS_DOWNLOAD_URL = 'https://github.com/Lilka-Tech/lilka/releases/latest/download/Lilka-win-x64.exe';
const DEFAULT_LINUX_DOWNLOAD_URL = 'https://github.com/Lilka-Tech/lilka/releases/latest/download/Lilka-linux-x86_64.AppImage';

type WebsiteEnv = Record<string, string | boolean | undefined>;

const httpUrlSchema = z
  .string()
  .url()
  .refine((value) => {
    const protocol = new URL(value).protocol;
    return protocol === 'http:' || protocol === 'https:';
  }, 'must be an absolute HTTP(S) URL.');

const websiteEnvSchema = z.object({
  [LILKA_APP_URL_ENV]: httpUrlSchema,
  [LILKA_API_URL_ENV]: httpUrlSchema.optional(),
  [LILKA_DOWNLOAD_URL_ENV]: z.string().url().optional(),
  [LILKA_WINDOWS_DOWNLOAD_URL_ENV]: z.string().url().optional(),
  [LILKA_LINUX_DOWNLOAD_URL_ENV]: z.string().url().optional(),
});

// @ts-expect-error import.meta.env is provided by Vite at runtime
export function getWebsiteConfig(env: WebsiteEnv = import.meta.env) {
  const parsedEnv = websiteEnvSchema.parse(env);

  return {
    lilkaAppUrl: parsedEnv[LILKA_APP_URL_ENV],
    lilkaApiUrl: (parsedEnv[LILKA_API_URL_ENV] || DEFAULT_API_URL).replace(/\/$/, ''),
    lilkaDownloadUrl: parsedEnv[LILKA_DOWNLOAD_URL_ENV] || DEFAULT_DOWNLOAD_URL,
    lilkaWindowsDownloadUrl: parsedEnv[LILKA_WINDOWS_DOWNLOAD_URL_ENV] || DEFAULT_WINDOWS_DOWNLOAD_URL,
    lilkaLinuxDownloadUrl: parsedEnv[LILKA_LINUX_DOWNLOAD_URL_ENV] || DEFAULT_LINUX_DOWNLOAD_URL,
  } as const;
}

export type WebsiteConfig = ReturnType<typeof getWebsiteConfig>;
