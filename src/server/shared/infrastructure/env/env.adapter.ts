import { Injectable } from '@nestjs/common';

@Injectable()
export class EnvAdapter {
  get httpPort(): number {
    return Number(process.env.PORT ?? 3000);
  }

  get marketplaceUrl(): string {
    return process.env.MARKETPLACE_API_URL ?? 'http://localhost:3001';
  }

  get isProduction(): boolean {
    return process.env.NODE_ENV === 'production';
  }

  get databaseUrl(): string {
    return process.env.DATABASE_URL ?? ':memory:';
  }

  get<T = string>(key: string): T {
    const v = process.env[key as string] as T | undefined;
    if (v === undefined) {
      throw new Error(`Env variable ${key} not defined`);
    }
    return v;
  }

  getOrDefault<T = string>(key: string, defaultValue: T): T {
    return (process.env[key as string] as T | undefined) ?? defaultValue;
  }
}
