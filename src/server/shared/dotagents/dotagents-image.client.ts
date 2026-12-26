import type { ImageModel, LanguageModel } from 'ai';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { providerFetch } from '@/server/shared/modules/ai/provider-fetch';
import type { ProviderAuthField } from '@/server/shared/types/ai-provider.type';
import type { DotAgentsGeneratedMediaAsset, DotAgentsGenerateImageRequest, DotAgentsGenerateImageResult, DotAgentsImageClient } from '@/shared/dotagents-sdk';
import { combineAbortSignals, type DotAgentsMediaIoPolicy, readValidatedMediaFile, saveGeneratedMediaFile } from './dotagents-media-storage.helper';

export interface CreateDotAgentsImageClientInput {
  readonly id: string;
  readonly modelName: string;
  readonly provider: string;
  readonly baseUrl?: string;
  readonly apiKey?: string;
  readonly authFields?: readonly ProviderAuthField[];
  readonly getImageModel: () => Promise<ImageModel | null>;
  readonly getLanguageModel?: () => Promise<LanguageModel>;
  readonly mediaPolicy: DotAgentsMediaIoPolicy;
  readonly defaultSignal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}

type RawGeneratedImage = { readonly uint8Array?: Uint8Array; readonly base64: string; readonly mediaType?: string };
type LoadedMediaFile = Awaited<ReturnType<typeof readValidatedMediaFile>>;

async function persistGeneratedImages(
  items: readonly RawGeneratedImage[],
  promptText: string,
  outputPath: string | undefined,
  policy: DotAgentsMediaIoPolicy,
): Promise<DotAgentsGeneratedMediaAsset[]> {
  const saved: DotAgentsGeneratedMediaAsset[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const bytes = item.uint8Array ?? Uint8Array.from(Buffer.from(item.base64, 'base64'));
    saved.push(
      await saveGeneratedMediaFile({
        bytes,
        mimeType: item.mediaType || 'image/png',
        kind: 'images',
        promptHint: promptText,
        index,
        total: items.length,
        outputPath,
        policy,
      }),
    );
  }
  return saved;
}

async function generateViaImageModel(
  input: CreateDotAgentsImageClientInput,
  imageModel: ImageModel,
  request: DotAgentsGenerateImageRequest,
  promptText: string,
  referenceFiles: readonly LoadedMediaFile[],
  maskFile: LoadedMediaFile | null,
  abortSignal?: AbortSignal,
): Promise<DotAgentsGenerateImageResult> {
  const sdk = await loadAiRuntime();
  const sdkPrompt =
    referenceFiles.length > 0
      ? {
          images: referenceFiles.map((file) => file.bytes),
          text: promptText,
          ...(maskFile ? { mask: maskFile.bytes } : {}),
        }
      : promptText;

  const response = await sdk.generateImage({
    model: imageModel,
    prompt: sdkPrompt,
    ...(request.n !== undefined ? { n: request.n } : {}),
    ...(request.size ? { size: request.size } : {}),
    ...(request.aspectRatio ? { aspectRatio: request.aspectRatio } : {}),
    ...(request.seed !== undefined ? { seed: request.seed } : {}),
    ...(abortSignal ? { abortSignal } : {}),
  });

  const rawImages = response.images ?? [];
  if (rawImages.length === 0) {
    throw new Error('DOTAGENTS_IMAGE_EMPTY_RESULT: The image model returned no generated images.');
  }

  return {
    images: await persistGeneratedImages(rawImages, promptText, request.outputPath, input.mediaPolicy),
    model: input.modelName,
    provider: input.provider,
  };
}

function buildChatImageProviderOptions(provider: string): Record<string, unknown> | undefined {
  const normalized = provider.toLowerCase();
  if (normalized === ProviderName.GOOGLE) return { google: { responseModalities: ['TEXT', 'IMAGE'] } };
  if (normalized === ProviderName.OPENROUTER) return { openrouter: { modalities: ['image', 'text'] } };
  return undefined;
}

async function generateViaChatModel(
  input: CreateDotAgentsImageClientInput,
  languageModel: LanguageModel,
  request: DotAgentsGenerateImageRequest,
  promptText: string,
  referenceFiles: readonly LoadedMediaFile[],
  maskFile: LoadedMediaFile | null,
  abortSignal?: AbortSignal,
): Promise<DotAgentsGenerateImageResult> {
  const sdk = await loadAiRuntime();
  const userParts: Array<{ type: 'text'; text: string } | { type: 'image'; image: Uint8Array; mediaType?: string }> = referenceFiles.map((ref) => ({
    type: 'image',
    image: ref.bytes,
    mediaType: ref.mimeType,
  }));
  if (maskFile) userParts.push({ type: 'image', image: maskFile.bytes, mediaType: maskFile.mimeType });
  const ratioHint = request.aspectRatio ? ` Aspect ratio: ${request.aspectRatio}.` : request.size ? ` Target size: ${request.size}.` : '';
  userParts.push({ type: 'text', text: `${promptText}${ratioHint}` });

  const providerOptions = buildChatImageProviderOptions(input.provider);
  const response = await sdk.generateText({
    model: languageModel,
    messages: [{ role: 'user', content: userParts }],
    ...(providerOptions ? { providerOptions: providerOptions as never } : {}),
    ...(abortSignal ? { abortSignal } : {}),
  });

  const imageFiles = (response.files ?? []).filter((file) => file.mediaType?.startsWith('image/'));
  if (imageFiles.length === 0) {
    throw new Error(
      `DOTAGENTS_IMAGE_EMPTY_RESULT: Model "${input.modelName}" responded without image files.${response.text ? ` Text: ${response.text.slice(0, 240)}` : ''}`,
    );
  }

  return {
    images: await persistGeneratedImages(imageFiles, promptText, request.outputPath, input.mediaPolicy),
    ...(response.text?.trim() ? { revisedPrompt: response.text.trim() } : {}),
    model: input.modelName,
    provider: input.provider,
  };
}

function resolveHfInferenceModelUrl(modelName: string, baseUrl?: string): string {
  const encodedModel = modelName
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const trimmed = baseUrl?.trim().replace(/\/+$/, '') ?? '';
  if (trimmed && !/huggingface\.co/i.test(trimmed)) {
    return `${trimmed}/models/${encodedModel}`;
  }
  return `https://router.huggingface.co/hf-inference/models/${encodedModel}`;
}

function parsePixelDimensions(size?: string): { width?: number; height?: number } {
  if (!size) return {};
  const match = /^(\d+)x(\d+)$/.exec(size.trim());
  if (!match) return {};
  return { width: Number(match[1]), height: Number(match[2]) };
}

function buildHfImagePayload(request: DotAgentsGenerateImageRequest, promptText: string, referenceFiles: readonly LoadedMediaFile[]): Record<string, unknown> {
  const { width, height } = parsePixelDimensions(request.size);
  const parameters: Record<string, unknown> = {
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
    ...(request.seed !== undefined ? { seed: request.seed } : {}),
  };
  if (referenceFiles.length > 0) {
    return {
      inputs: Buffer.from(referenceFiles[0].bytes).toString('base64'),
      parameters: { ...parameters, prompt: promptText },
    };
  }
  return {
    inputs: promptText,
    ...(Object.keys(parameters).length > 0 ? { parameters } : {}),
  };
}

async function decodeHfImageResponse(response: Response): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const contentType = response.headers.get('content-type')?.split(';')[0]?.trim() || 'image/png';
  if (contentType.includes('application/json')) {
    const json = (await response.json()) as { image?: string; data?: Array<{ b64_json?: string }> };
    const b64 = json.image ?? json.data?.[0]?.b64_json;
    if (!b64) throw new Error('DOTAGENTS_IMAGE_EMPTY_RESULT: Hugging Face returned JSON without image payload.');
    return { bytes: Uint8Array.from(Buffer.from(b64, 'base64')), mimeType: 'image/png' };
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) throw new Error('DOTAGENTS_IMAGE_EMPTY_RESULT: Hugging Face returned an empty image payload.');
  return { bytes, mimeType: contentType };
}

async function generateViaHuggingFaceInference(
  input: CreateDotAgentsImageClientInput,
  fetchFn: typeof fetch,
  request: DotAgentsGenerateImageRequest,
  promptText: string,
  referenceFiles: readonly LoadedMediaFile[],
  abortSignal?: AbortSignal,
): Promise<DotAgentsGenerateImageResult> {
  const apiKey = input.apiKey?.trim() || input.authFields?.find((f) => f.value?.trim())?.value?.trim();
  if (!apiKey) throw new Error('DOTAGENTS_IMAGE_API_KEY_REQUIRED: Configure the Hugging Face API token in Console › Providers.');

  const response = await fetchFn(resolveHfInferenceModelUrl(input.modelName, input.baseUrl), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'image/png, image/jpeg, image/webp, application/json',
    },
    body: JSON.stringify(buildHfImagePayload(request, promptText, referenceFiles)),
    signal: abortSignal,
  });

  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 240);
    throw new Error(`DOTAGENTS_IMAGE_HF_HTTP_${response.status}${detail ? `: ${detail}` : ''}`);
  }

  const decoded = await decodeHfImageResponse(response);
  const saved = await persistGeneratedImages(
    [{ uint8Array: decoded.bytes, base64: '', mediaType: decoded.mimeType }],
    promptText,
    request.outputPath,
    input.mediaPolicy,
  );
  return { images: saved, model: input.modelName, provider: input.provider };
}

/**
 * Runtime-agnostic image generation & editing client for DotAgents tools/hooks.
 * Supports dedicated `ImageModel` endpoints (DALL-E, GPT Image, Imagen,
 * Flux, xAI, Replicate), Hugging Face Inference Router HTTP models, and
 * multimodal chat-to-image models (Gemini Image, OpenRouter) transparently.
 */
export function createDotAgentsImageClient(input: CreateDotAgentsImageClientInput): DotAgentsImageClient {
  const fetchFn = input.fetchImpl ?? providerFetch;

  return {
    id: input.id,
    provider: input.provider,

    async generate(request: DotAgentsGenerateImageRequest): Promise<DotAgentsGenerateImageResult> {
      const promptText = request.prompt.trim();
      if (!promptText) {
        throw new Error('DOTAGENTS_IMAGE_PROMPT_REQUIRED: A non-empty prompt is required to generate an image.');
      }

      const abortSignal = combineAbortSignals(request.signal, input.defaultSignal);
      const imageModel = await input.getImageModel();
      const referenceFiles = await Promise.all(
        (request.referenceImagePaths ?? []).map((filePath) => readValidatedMediaFile(filePath, input.mediaPolicy, 'image/png')),
      );
      const maskFile = request.maskPath ? await readValidatedMediaFile(request.maskPath, input.mediaPolicy, 'image/png') : null;

      if (imageModel) {
        return await generateViaImageModel(input, imageModel, request, promptText, referenceFiles, maskFile, abortSignal);
      }

      if (input.provider.toLowerCase() === ProviderName.HUGGINGFACE) {
        return await generateViaHuggingFaceInference(input, fetchFn, request, promptText, referenceFiles, abortSignal);
      }

      if (!input.getLanguageModel) {
        throw new Error(`DOTAGENTS_IMAGE_MODEL_UNSUPPORTED: Provider "${input.provider}" does not expose an image endpoint for "${input.modelName}".`);
      }

      const languageModel = await input.getLanguageModel();
      return await generateViaChatModel(input, languageModel, request, promptText, referenceFiles, maskFile, abortSignal);
    },
  };
}
