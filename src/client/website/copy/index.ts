import type { WebsiteLocale } from '../i18n/routing';
import { siteCopyEn } from './site.en';
import { siteCopyPt } from './site.pt';
import type { SiteCopy } from './types';

export function getSiteCopy(locale: WebsiteLocale): SiteCopy {
  return locale === 'pt-BR' ? siteCopyPt : siteCopyEn;
}
