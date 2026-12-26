import { providerDisplayName } from '@/client/lilka/features/console/modelPresentation';
import { UI_LOCALE } from '@/client/lilka/i18n';
import { isLilkaFreeModel } from '@/server/shared/helpers/lilka-free-model';
import { modelHasCapability } from '@/shared/models/model-capabilities';
import { resolveModelPipelineTasks } from '@/shared/models/model-pipeline-tasks';

export type ModelPickerItem = {
  id: string;
  name: string;
  interactionKind?: 'generative' | 'choice' | 'embedding' | 'transcription' | 'media' | string | null;
  inputModalities?: string[] | null;
  outputModalities?: string[] | null;
  pipelineTag?: string | null;
  provider?: { name?: string | null } | null;
};

export type ModelProviderGroup = {
  providerName: string;
  displayName: string;
  models: ModelPickerItem[];
};

const collator = new Intl.Collator(UI_LOCALE, { sensitivity: 'base' });

/** Groups models by provider for agent pickers; Lilka Free first when configured. */
export function groupModelsForPicker(
  models: readonly ModelPickerItem[],
  options: {
    lilkaFreeConfigured?: boolean;
    filter?: (model: ModelPickerItem) => boolean;
    excludeIds?: ReadonlySet<string>;
    query?: string;
  } = {},
): ModelProviderGroup[] {
  const query = options.query?.trim().toLowerCase() ?? '';
  const exclude = options.excludeIds ?? new Set<string>();
  const filtered = models.filter((model) => {
    if (exclude.has(model.id)) return false;
    if (!modelHasCapability(model, 'text_generation') && !modelHasCapability(model, 'decisions')) return false;
    if (isLilkaFreeModel(model) && !options.lilkaFreeConfigured) return false;
    if (options.filter && !options.filter(model)) return false;
    if (!query) return true;
    const tasks = resolveModelPipelineTasks(model);
    const haystack = `${model.name} ${model.provider?.name ?? ''} ${tasks.join(' ')} ${tasks.map((t) => t.replaceAll('-', ' ')).join(' ')}`.toLowerCase();
    return haystack.includes(query);
  });

  const buckets = new Map<string, ModelPickerItem[]>();
  for (const model of filtered) {
    const providerName = (model.provider?.name ?? 'unknown').toLowerCase();
    const list = buckets.get(providerName) ?? [];
    list.push(model);
    buckets.set(providerName, list);
  }

  const groups: ModelProviderGroup[] = [...buckets.entries()].map(([providerName, items]) => ({
    providerName,
    displayName: providerDisplayName(providerName),
    models: [...items].sort((a, b) => collator.compare(a.name, b.name)),
  }));

  groups.sort((a, b) => collator.compare(a.displayName, b.displayName));

  if (options.lilkaFreeConfigured) {
    const lilkaIndex = groups.findIndex((group) => group.models.some(isLilkaFreeModel));
    if (lilkaIndex > 0) {
      const [lilkaGroup] = groups.splice(lilkaIndex, 1);
      groups.unshift(lilkaGroup);
    }
  }

  return groups;
}
