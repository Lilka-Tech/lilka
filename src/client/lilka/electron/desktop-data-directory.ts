import { resolveLilkaDataDirectory } from '../../../server/shared/helpers/lilka-data-directory';

/** Explicitly isolates the packaged runtime and Electron profile for local validation. */
export function resolveDesktopDataDirectory(override = process.env.LILKA_DATA_DIR, home?: string): string {
  return resolveLilkaDataDirectory(override, home);
}
