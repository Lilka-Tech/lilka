interface ModelWithProvider {
  id: string;
  name: string;
  providerName: string;
  inputModalities: string[];
  outputModalities: string[];
}

export function groupModelsByProvider<T extends ModelWithProvider>(models: T[]): [string, T[]][] {
  const map = new Map<string, T[]>();

  for (const model of models) {
    const group = map.get(model.providerName);
    if (group) {
      group.push(model);
    } else {
      map.set(model.providerName, [model]);
    }
  }

  return Array.from(map.entries());
}
