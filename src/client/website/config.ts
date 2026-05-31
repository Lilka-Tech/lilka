import { z } from 'zod';

const LILKA_APP_URL_ENV = 'VITE_LILKA_APP_URL';

type WebsiteEnv = Record<string, string | boolean | undefined>;

const websiteEnvSchema = z.object({
  [LILKA_APP_URL_ENV]: z
    .string()
    .url()
    .refine((value) => {
      const protocol = new URL(value).protocol;
      return protocol === 'http:' || protocol === 'https:';
    }, 'VITE_LILKA_APP_URL must be an absolute HTTP(S) URL.'),
});

// @ts-expect-error import.meta.env is provided by Vite at runtime
export function getWebsiteConfig(env: WebsiteEnv = import.meta.env) {
  const parsedEnv = websiteEnvSchema.parse(env);

  return {
    lilkaAppUrl: parsedEnv[LILKA_APP_URL_ENV],
  } as const;
}

export type WebsiteConfig = ReturnType<typeof getWebsiteConfig>;
