import { type DotAgentsHookBundleDocument, parseHookBundleYaml } from '@/server/shared/dotagents';

export type HookBundleDownload = {
  bundleManifest: DotAgentsHookBundleDocument;
  /** Hook and shared files keyed relative to the bundle root. */
  bundleFiles: Record<string, string>;
};

/**
 * Reads a hook bundle package through an injected reader: the manifest plus
 * every hook and shared file it declares. Returns null for non-bundle packages.
 */
export async function collectHookBundleDownload(input: {
  packageJson: Record<string, unknown>;
  readFile: (relativePath: string) => Promise<string>;
}): Promise<HookBundleDownload | null> {
  const bundlePath = input.packageJson.bundle;
  if (typeof bundlePath !== 'string' || !bundlePath.trim()) return null;
  const directory = bundlePath.includes('/') ? bundlePath.slice(0, bundlePath.lastIndexOf('/') + 1) : '';
  const bundleManifest = parseHookBundleYaml(await input.readFile(bundlePath));
  const bundleFiles: Record<string, string> = {};
  for (const hook of bundleManifest.hooks) bundleFiles[hook.file] = await input.readFile(`${directory}${hook.file}`);
  for (const file of bundleManifest.files) bundleFiles[file] = await input.readFile(`${directory}${file}`);
  return { bundleManifest, bundleFiles };
}
