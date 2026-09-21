import type { CognitivePolicy } from '@/server/shared/types/cognitive-policy';

export type CognitiveToolFilter = {
  denyAll?: true;
  denied: string[];
  allowed: string[];
};

export function parseToolNameList(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  return [
    ...new Set(
      raw
        .split(/[\n,]+/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}

export function parseToolFilterFromPrompts(prompts: Record<string, string>): CognitiveToolFilter {
  return {
    denied: parseToolNameList(prompts.deniedToolNames),
    allowed: parseToolNameList(prompts.allowedToolNames),
  };
}

export function isToolNameAllowedByFilter(name: string, filter: CognitiveToolFilter): boolean {
  if (filter.denyAll) return false;
  const normalized = name.trim();
  if (!normalized) return false;
  if (filter.denied.some((denied) => denied === normalized)) return false;
  if (filter.allowed.length > 0 && !filter.allowed.includes(normalized)) return false;
  return true;
}

export function filterToolNames(names: string[], filter: CognitiveToolFilter | undefined): string[] {
  if (!filter || (!filter.denyAll && !filter.denied.length && !filter.allowed.length)) return names;
  return names.filter((name) => isToolNameAllowedByFilter(name, filter));
}

export function policyToolFilter(policy: CognitivePolicy | null | undefined): CognitiveToolFilter | undefined {
  const filter = policy?.toolFilter;
  if (!filter) return undefined;
  if (!filter.denyAll && !filter.denied.length && !filter.allowed.length) return undefined;
  return filter;
}

export function filterToolRecord<T>(tools: Record<string, T>, policy: CognitivePolicy | null | undefined): Record<string, T> {
  const filter = policyToolFilter(policy);
  if (!filter) return tools;
  const output: Record<string, T> = {};
  for (const [name, value] of Object.entries(tools)) {
    if (isToolNameAllowedByFilter(name, filter)) output[name] = value;
  }
  return output;
}
