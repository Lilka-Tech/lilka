import { HttpPort } from '@/server/shared/modules/http/http.port';
import { inferInteractionKindFromModalities, modelSupportsTextChat, normalizeModalityList } from '@/shared/models/model-capabilities';
import { hfPipelineTagToProfile, normalizePipelineTag } from '@/shared/models/model-pipeline-tasks';
import type { ModelEntity } from '../../domain/entities/model.entity';
import type { ModelUpdatePayload } from '../../domain/repositories/models.repository';

export const HF_MULTIMODAL_HUB_TASKS = [
  'any-to-any',
  'image-text-to-text',
  'image-to-text',
  'audio-text-to-text',
  'video-text-to-text',
  'text-to-image',
  'image-to-image',
  'text-to-speech',
  'text-to-audio',
  'automatic-speech-recognition',
  'text-to-video',
  'feature-extraction',
] as const;

export interface HuggingFaceDiscoveredModelMeta {
  readonly pipelineTag?: string;
  readonly inputModalities?: string[];
  readonly outputModalities?: string[];
}

interface HfHubModelRow {
  id?: unknown;
  modelId?: unknown;
  // biome-ignore lint/style/useNamingConvention: Hugging Face Hub API schema
  pipeline_tag?: unknown;
}

interface HfRouterModelRow {
  id?: unknown;
  // biome-ignore lint/style/useNamingConvention: Hugging Face Router API schema
  pipeline_tag?: unknown;
  architecture?: {
    // biome-ignore lint/style/useNamingConvention: OpenAI/HF Router model architecture schema
    input_modalities?: unknown;
    // biome-ignore lint/style/useNamingConvention: OpenAI/HF Router model architecture schema
    output_modalities?: unknown;
  };
}

export function resolveHuggingFaceHubBaseUrl(): string {
  const configured = process.env.HUGGINGFACE_CATALOG_BASE_URL?.trim();
  return (configured || 'https://huggingface.co/api').replace(/\/+$/, '');
}

export function resolveHuggingFaceRouterBaseUrl(configuredBaseUrl?: string): string {
  const trimmed = configuredBaseUrl?.trim().replace(/\/+$/, '') ?? '';
  if (!trimmed || /^https:\/\/api-inference\.huggingface\.co$/i.test(trimmed)) {
    return 'https://router.huggingface.co/v1';
  }
  return trimmed;
}

function encodeModelPath(modelName: string): string {
  return modelName
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const normalized = normalizeModalityList(value.filter((item): item is string => typeof item === 'string'));
  return normalized.length > 0 ? normalized : undefined;
}

function extractHfRowMeta(row: HfRouterModelRow): HuggingFaceDiscoveredModelMeta | undefined {
  const pipelineTag = typeof row.pipeline_tag === 'string' ? (normalizePipelineTag(row.pipeline_tag) ?? undefined) : undefined;
  const inputModalities = stringList(row.architecture?.input_modalities);
  const outputModalities = stringList(row.architecture?.output_modalities);
  const meta: Record<string, unknown> = {};
  if (pipelineTag) meta.pipelineTag = pipelineTag;
  if (inputModalities) meta.inputModalities = inputModalities;
  if (outputModalities) meta.outputModalities = outputModalities;
  return Object.keys(meta).length > 0 ? (meta as HuggingFaceDiscoveredModelMeta) : undefined;
}

function parseHfRouterRow(raw: unknown): { id: string; meta?: HuggingFaceDiscoveredModelMeta } | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as HfRouterModelRow;
  const id = typeof row.id === 'string' ? row.id.trim() : '';
  if (!id) return null;
  const meta = extractHfRowMeta(row);
  return meta ? { id, meta } : { id };
}

export function extractHuggingFaceRouterModels(payload: unknown): {
  names: string[];
  metadata: Map<string, HuggingFaceDiscoveredModelMeta>;
} {
  const record = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : null;
  const list = Array.isArray(record?.data) ? record.data : Array.isArray(record?.models) ? record.models : [];
  const names: string[] = [];
  const metadata = new Map<string, HuggingFaceDiscoveredModelMeta>();

  for (const raw of list) {
    const parsed = parseHfRouterRow(raw);
    if (!parsed) continue;
    names.push(parsed.id);
    if (parsed.meta) metadata.set(parsed.id, parsed.meta);
  }

  return { names, metadata };
}

export async function fetchHuggingFaceHubTaskModels(
  httpPort: HttpPort,
  headers: Record<string, string>,
  limitPerTask = 12,
): Promise<Map<string, HuggingFaceDiscoveredModelMeta>> {
  const hubBase = resolveHuggingFaceHubBaseUrl();
  const discovered = new Map<string, HuggingFaceDiscoveredModelMeta>();

  const settled = await Promise.allSettled(
    HF_MULTIMODAL_HUB_TASKS.map(async (task) => {
      const [response, error] = await httpPort.get<HfHubModelRow[]>({
        url: `${hubBase}/models`,
        query: {
          // biome-ignore lint/style/useNamingConvention: Hugging Face Hub query parameter
          pipeline_tag: task,
          // biome-ignore lint/style/useNamingConvention: Hugging Face Hub query parameter
          inference_provider: 'all',
          sort: 'downloads',
          direction: '-1',
          limit: String(limitPerTask),
        },
        headers,
        timeout: 8000,
        failureLogLevel: 'debug',
      });
      if (error || !response || response.statusCode !== 200 || !Array.isArray(response.body)) return [];
      return response.body.flatMap((entry) => {
        const id = typeof entry?.id === 'string' ? entry.id.trim() : typeof entry?.modelId === 'string' ? entry.modelId.trim() : '';
        if (!id) return [];
        const rawTag = typeof entry.pipeline_tag === 'string' ? entry.pipeline_tag : task;
        const pipelineTag = normalizePipelineTag(rawTag) ?? task;
        return [{ id, pipelineTag }];
      });
    }),
  );

  for (const outcome of settled) {
    if (outcome.status !== 'fulfilled') continue;
    for (const item of outcome.value) {
      if (!discovered.has(item.id)) {
        discovered.set(item.id, { pipelineTag: item.pipelineTag });
      }
    }
  }

  return discovered;
}

export async function fetchHuggingFaceModelPipelineTag(httpPort: HttpPort, modelName: string): Promise<string | null> {
  const trimmed = modelName.trim();
  if (!trimmed) return null;
  const hubBase = resolveHuggingFaceHubBaseUrl();
  const [response, error] = await httpPort.get<HfHubModelRow>({
    url: `${hubBase}/models/${encodeModelPath(trimmed)}`,
    timeout: 6000,
    failureLogLevel: 'debug',
  });
  if (error || !response || response.statusCode !== 200 || !response.body) return null;
  return typeof response.body.pipeline_tag === 'string' ? normalizePipelineTag(response.body.pipeline_tag) : null;
}

type HfModelPatchTarget = Pick<ModelEntity, 'interactionKind' | 'inputModalities' | 'outputModalities' | 'pipelineTag' | 'capabilitiesManualOverride'>;

function hasProfileDiff(
  existing: HfModelPatchTarget,
  next: { pipelineTag: string | null; interactionKind: string; inputModalities: string[]; outputModalities: string[] },
): boolean {
  return (
    existing.pipelineTag !== next.pipelineTag ||
    existing.interactionKind !== next.interactionKind ||
    JSON.stringify(existing.inputModalities ?? []) !== JSON.stringify(next.inputModalities) ||
    JSON.stringify(existing.outputModalities ?? []) !== JSON.stringify(next.outputModalities)
  );
}

function firstNonEmptyList(...candidates: Array<string[] | undefined | null>): string[] | null {
  for (const list of candidates) {
    if (list && list.length > 0) return list;
  }
  return null;
}

function resolveModalityFallback(primary: string[] | undefined, tagList: string[] | undefined, existingList: string[] | undefined): string[] {
  return firstNonEmptyList(primary, tagList, existingList) ?? ['text'];
}

function hasHfSignal(tagProfile: ReturnType<typeof hfPipelineTagToProfile>, meta: HuggingFaceDiscoveredModelMeta): boolean {
  if (tagProfile) return true;
  return Boolean(firstNonEmptyList(meta.inputModalities, meta.outputModalities));
}

function resolveKindAndTag(
  existing: HfModelPatchTarget,
  meta: HuggingFaceDiscoveredModelMeta,
  tagProfile: ReturnType<typeof hfPipelineTagToProfile>,
  nextInputs: string[],
  nextOutputs: string[],
) {
  if (tagProfile) return { nextKind: tagProfile.interactionKind, nextPipelineTag: tagProfile.pipelineTag };
  const nextKind = inferInteractionKindFromModalities(nextInputs, nextOutputs, existing.interactionKind || 'generative');
  const nextPipelineTag = meta.pipelineTag ?? existing.pipelineTag ?? null;
  return { nextKind, nextPipelineTag };
}

function resolveNextHfProfile(existing: HfModelPatchTarget, meta: HuggingFaceDiscoveredModelMeta) {
  const tagProfile = meta.pipelineTag ? hfPipelineTagToProfile(meta.pipelineTag) : null;
  if (!hasHfSignal(tagProfile, meta)) return null;

  const nextInputs = resolveModalityFallback(meta.inputModalities, tagProfile?.inputModalities, existing.inputModalities);
  const nextOutputs = resolveModalityFallback(meta.outputModalities, tagProfile?.outputModalities, existing.outputModalities);
  const { nextKind, nextPipelineTag } = resolveKindAndTag(existing, meta, tagProfile, nextInputs, nextOutputs);
  return { tagProfile, nextInputs, nextOutputs, nextKind, nextPipelineTag };
}

export function buildHuggingFaceModelPatch(existing: HfModelPatchTarget, meta?: HuggingFaceDiscoveredModelMeta): ModelUpdatePayload | null {
  if (!meta || existing.capabilitiesManualOverride) return null;
  const resolved = resolveNextHfProfile(existing, meta);
  if (!resolved) return null;

  const { tagProfile, nextInputs, nextOutputs, nextKind, nextPipelineTag } = resolved;
  if (!hasProfileDiff(existing, { pipelineTag: nextPipelineTag, interactionKind: nextKind, inputModalities: nextInputs, outputModalities: nextOutputs })) {
    return null;
  }

  const supportsText = modelSupportsTextChat({ interactionKind: nextKind, inputModalities: nextInputs, outputModalities: nextOutputs });
  return {
    pipelineTag: nextPipelineTag,
    interactionKind: nextKind,
    inputModalities: nextInputs,
    outputModalities: nextOutputs,
    supportsTools: tagProfile ? tagProfile.supportsTools : supportsText,
    supportsStreaming: tagProfile ? tagProfile.supportsStreaming : supportsText,
  };
}
