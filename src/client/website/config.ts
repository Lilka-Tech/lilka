import { z } from 'zod';

const LILKA_APP_URL_ENV = 'VITE_LILKA_APP_URL';
const LILKA_DOWNLOAD_URL_ENV = 'VITE_LILKA_DOWNLOAD_URL';
const LILKA_WINDOWS_DOWNLOAD_URL_ENV = 'VITE_LILKA_WINDOWS_DOWNLOAD_URL';
const DEFAULT_DOWNLOAD_URL = 'https://github.com/Lilka-Tech/lilka-releases/releases/latest/download/Lilka-0.0.1-arm64.dmg';
const DEFAULT_WINDOWS_DOWNLOAD_URL = 'https://github.com/Lilka-Tech/lilka-releases/releases/latest/download/Lilka-Setup-0.0.1-x64.exe';

type WebsiteEnv = Record<string, string | boolean | undefined>;

const websiteEnvSchema = z.object({
  [LILKA_APP_URL_ENV]: z
    .string()
    .url()
    .refine((value) => {
      const protocol = new URL(value).protocol;
      return protocol === 'http:' || protocol === 'https:';
    }, 'VITE_LILKA_APP_URL must be an absolute HTTP(S) URL.'),
  [LILKA_DOWNLOAD_URL_ENV]: z.string().url().optional(),
  [LILKA_WINDOWS_DOWNLOAD_URL_ENV]: z.string().url().optional(),
});

// @ts-expect-error import.meta.env is provided by Vite at runtime
export function getWebsiteConfig(env: WebsiteEnv = import.meta.env) {
  const parsedEnv = websiteEnvSchema.parse(env);

  return {
    lilkaAppUrl: parsedEnv[LILKA_APP_URL_ENV],
    lilkaDownloadUrl: parsedEnv[LILKA_DOWNLOAD_URL_ENV] || DEFAULT_DOWNLOAD_URL,
    lilkaWindowsDownloadUrl: parsedEnv[LILKA_WINDOWS_DOWNLOAD_URL_ENV] || DEFAULT_WINDOWS_DOWNLOAD_URL,
  } as const;
}

export type WebsiteConfig = ReturnType<typeof getWebsiteConfig>;
