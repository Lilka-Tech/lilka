/** Public marketplace source of truth shared by the desktop server and the cloud API. */
export const MARKETPLACE_REPOSITORY = 'Lilka-Tech/lilka';
export const MARKETPLACE_ROOT = 'src/assets/marketplace';
export const MARKETPLACE_CATALOG_PATH = `${MARKETPLACE_ROOT}/catalog`;
export const MARKETPLACE_PACKAGES_PATH = `${MARKETPLACE_ROOT}/packages`;
export const MARKETPLACE_CATALOG_ENTRIES_PATH = `${MARKETPLACE_CATALOG_PATH}/entries`;
export const MARKETPLACE_CATALOG_INDEX_URL = `https://raw.githubusercontent.com/${MARKETPLACE_REPOSITORY}/main/${MARKETPLACE_CATALOG_PATH}/index.json`;
export const MARKETPLACE_SKILLS_INDEX_URL = `https://raw.githubusercontent.com/${MARKETPLACE_REPOSITORY}/main/${MARKETPLACE_CATALOG_PATH}/skills.json`;
