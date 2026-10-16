/** A navigation intent can mount twice (StrictMode) or remount during HMR. */
export function createProjectOpeningRegistry<T>() {
  const requests = new Map<string, Promise<T>>();
  return (projectId: string, intent: string, create: () => Promise<T>): Promise<T> => {
    const key = `${projectId}:${intent}`;
    const existing = requests.get(key);
    if (existing) return existing;
    const request = Promise.resolve().then(create);
    requests.set(key, request);
    const oldest = requests.keys().next().value;
    if (requests.size > 64 && oldest) requests.delete(oldest);
    return request;
  };
}

const registryKey = Symbol.for('lilka.project-opening-conversations');
const registries = globalThis as typeof globalThis & { [registryKey]?: ReturnType<typeof createProjectOpeningRegistry<unknown>> };
const registry = registries[registryKey] ?? createProjectOpeningRegistry();
registries[registryKey] = registry;
export const ensureProjectOpeningConversation = registry;

export function createProjectOpeningIntentRegistry() {
  const intents = new Map<string, { token: string; explicit: string | null }>();
  return (projectId: string, explicit: string | null, initialNavigationKey: string): string => {
    const current = intents.get(projectId);
    if (current && (!explicit || explicit === current.explicit)) return current.token;
    const next = { token: explicit ?? initialNavigationKey, explicit };
    intents.set(projectId, next);
    if (intents.size > 64) {
      const oldest = intents.keys().next().value;
      if (oldest) intents.delete(oldest);
    }
    return next.token;
  };
}

const intentsKey = Symbol.for('lilka.project-opening-intents');
const intentGlobals = globalThis as typeof globalThis & { [intentsKey]?: ReturnType<typeof createProjectOpeningIntentRegistry> };
const intentRegistry = intentGlobals[intentsKey] ?? createProjectOpeningIntentRegistry();
intentGlobals[intentsKey] = intentRegistry;
export const resolveProjectOpeningIntent = intentRegistry;

/** Binding may only affect an unbound agent chat owned by the visible project. */
export function shouldBindProjectConversation(
  conversation: { kind?: string; projectId?: string | null; targetId?: string | null } | null | undefined,
  projectId?: string | null,
): boolean {
  return Boolean(projectId && conversation?.projectId === projectId && conversation.kind === 'agent' && !conversation.targetId);
}
