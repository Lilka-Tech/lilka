export type HookBundleRef = { name: string; version?: string };
export type HookBindingScope = { bundles: HookBundleRef[]; resolution: 'compose' | 'override' };
export type HookBindingDocument = {
  project?: HookBindingScope;
  agents?: Record<string, HookBindingScope>;
  subprojects?: Record<string, HookBindingScope>;
};
export type ResolvedHookBindings = {
  bundles: HookBundleRef[];
  resolution: 'compose' | 'override';
  inheritedFromProject: HookBundleRef[];
};

export function resolveHookBindings(input: { document: HookBindingDocument; agent: string; subproject?: string }): ResolvedHookBindings {
  const project = input.document.project;
  const subproject = input.subproject ? input.document.subprojects?.[input.subproject] : undefined;
  const agent = input.document.agents?.[input.agent];
  const projectBundles = dedupeBundles(project?.bundles ?? []);
  let bundles = projectBundles;
  if (subproject) bundles = applyScope(bundles, subproject);
  if (agent) bundles = applyScope(bundles, agent);
  const surviving = new Set(bundles.map(bundleKey));
  return deepFreeze({
    bundles,
    resolution: agent?.resolution ?? subproject?.resolution ?? project?.resolution ?? 'compose',
    inheritedFromProject: projectBundles.filter((bundle) => surviving.has(bundleKey(bundle))),
  });
}

function applyScope(inherited: HookBundleRef[], scope: HookBindingScope): HookBundleRef[] {
  return scope.resolution === 'override' ? dedupeBundles(scope.bundles) : dedupeBundles([...inherited, ...scope.bundles]);
}

function dedupeBundles(bundles: HookBundleRef[]): HookBundleRef[] {
  const seen = new Set<string>();
  const result: HookBundleRef[] = [];
  for (const bundle of bundles) {
    const key = bundleKey(bundle);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(canonicalBundle(bundle));
  }
  return result;
}

function bundleKey(bundle: HookBundleRef): string {
  return JSON.stringify([bundle.name, bundle.version ?? null]);
}

function canonicalBundle(bundle: HookBundleRef): HookBundleRef {
  return bundle.version === undefined ? { name: bundle.name } : { name: bundle.name, version: bundle.version };
}

function deepFreeze<T>(value: T): T {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const item of Object.values(value)) deepFreeze(item);
  return value;
}
