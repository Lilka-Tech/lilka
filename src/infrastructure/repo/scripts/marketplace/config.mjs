export const MARKETPLACE_ROOT = 'src/assets/marketplace';
export const CATALOG_ROOT = `${MARKETPLACE_ROOT}/catalog`;
export const ENTRIES_ROOT = `${CATALOG_ROOT}/entries`;
export const METADATA_ROOT = `${MARKETPLACE_ROOT}/metadata`;
export const PACKAGES_ROOT = `${MARKETPLACE_ROOT}/packages`;
export const CATALOG_REPOSITORY = 'Lilka-Tech/lilka';
export const LEGACY_CATALOG_REPOSITORY = 'Lilka-Tech/lilka-marketplace';
export const IN_REPO_REF = 'in-repo';
export const CATALOG_NAMES = ['index', 'agents', 'agencies', 'skills', 'appearances'];
export const IMMUTABLE_REF = /^[a-f0-9]{40}$/;

export function splitRepository(repository) {
  const [owner, repo] = repository.split('/');
  return { owner, repo };
}

export function isCatalogRepository(source) {
  const { owner, repo } = splitRepository(CATALOG_REPOSITORY);
  return source.owner.toLowerCase() === owner.toLowerCase() && source.repo.toLowerCase() === repo.toLowerCase();
}

export function isLegacyCatalogRepository(source) {
  const { owner, repo } = splitRepository(LEGACY_CATALOG_REPOSITORY);
  return source.owner.toLowerCase() === owner.toLowerCase() && source.repo.toLowerCase() === repo.toLowerCase();
}
