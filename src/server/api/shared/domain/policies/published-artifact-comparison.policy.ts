export function arePublishedArtifactsEqual(left: unknown, right: unknown): boolean {
  return stableArtifactJson(left) === stableArtifactJson(right);
}

function stableArtifactJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableArtifactJson).join(',')}]`;
  }

  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey))
      .map(([key, entryValue]) => `${JSON.stringify(key)}:${stableArtifactJson(entryValue)}`);

    return `{${entries.join(',')}}`;
  }

  return JSON.stringify(value);
}
