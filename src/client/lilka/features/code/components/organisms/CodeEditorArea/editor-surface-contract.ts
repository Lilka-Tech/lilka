/** Lightweight editor identity/types; importing panel chrome must not evaluate Monaco. */
export const EXPLORER_TAB_KEY = '__explorer__';
export interface CodeWorkspaceChange {
  version: number;
  changedPaths: string[];
}
