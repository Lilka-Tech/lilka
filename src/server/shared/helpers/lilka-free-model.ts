/** Stable identity of the built-in custom model; accepts legacy catalogs during migration. */
export const LILKA_FREE_MODEL_NAME = 'Lilka Free';
export function isLilkaFreeModel(model?: { name?: string; provider?: { name?: string | null } | null } | null): boolean {
  return model?.provider?.name === 'lilka-free' || (model?.provider?.name === 'custom-models' && model.name === LILKA_FREE_MODEL_NAME);
}
