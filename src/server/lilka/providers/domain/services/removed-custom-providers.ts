import { ProviderClassifier } from './provider-classifier.service';

/** Legacy demo rows that may still exist in local SQLite; never part of the official catalog. */
const REMOVED_CUSTOM_PROVIDER_KEYS = new Set(['landingdemolocal']);

export function removedCustomProviderKey(name: string | null | undefined): string {
  return (name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

export function isRemovedCustomProvider(name: string | null | undefined): boolean {
  if (!name?.trim()) return false;
  if (ProviderClassifier.isKnown(name)) return false;
  return REMOVED_CUSTOM_PROVIDER_KEYS.has(removedCustomProviderKey(name));
}
