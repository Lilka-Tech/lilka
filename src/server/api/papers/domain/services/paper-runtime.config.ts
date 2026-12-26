import { isApiLocalOrTestEnv } from '@/server/api/shared/api-database.config';

export function isPaperLocalMode(): boolean {
  return isApiLocalOrTestEnv(process.env.NODE_ENV);
}

export function isPaperWriteAllowed(): boolean {
  return isPaperLocalMode() && process.env.LILKA_PAPERS_ALLOW_WRITE !== 'false';
}

export function isPapersSeedDisabled(): boolean {
  return process.env.LILKA_DISABLE_PAPERS_SEED === 'true';
}
