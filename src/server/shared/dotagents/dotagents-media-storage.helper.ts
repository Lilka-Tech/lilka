import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import type { DotAgentsGeneratedMediaAsset } from '@/shared/dotagents-sdk';

export type MediaAssetKind = 'images' | 'audio' | 'video';

export interface DotAgentsMediaIoPolicy {
  readonly outputRoot: string;
  readonly projectRoot?: string | null;
  readonly validateReadPath?: (targetPath: string) => Promise<string>;
  readonly validateWritePath?: (targetPath: string) => Promise<string>;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/ogg': '.ogg',
  'audio/opus': '.opus',
  'audio/aac': '.aac',
  'audio/flac': '.flac',
  'audio/webm': '.webm',
  'audio/mp4': '.m4a',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'application/pdf': '.pdf',
};

const EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.pdf': 'application/pdf',
};

const MAX_LOCAL_READ_BYTES = 50 * 1024 * 1024;

export function inferMimeTypeFromPath(filePath: string, fallback = 'application/octet-stream'): string {
  const ext = extname(filePath).toLowerCase();
  return EXT_TO_MIME[ext] ?? fallback;
}

export function extensionForMimeType(mimeType: string, fallback = '.bin'): string {
  const normalized = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  return MIME_TO_EXT[normalized] ?? fallback;
}

export function slugifyMediaHint(text: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return cleaned || 'asset';
}

export function parseDataUrl(dataUrl: string): { bytes: Uint8Array; mimeType: string } {
  const match = /^data:([^;,]+)?(?:;base64)?,(.*)$/i.exec(dataUrl.trim());
  if (!match) throw new Error('DOTAGENTS_INVALID_DATA_URL');
  const mimeType = match[1]?.trim() || 'application/octet-stream';
  const isBase64 = /^data:[^,]*;base64,/i.test(dataUrl.trim());
  const bytes = isBase64 ? Uint8Array.from(Buffer.from(match[2], 'base64')) : new TextEncoder().encode(decodeURIComponent(match[2]));
  return { bytes, mimeType };
}

export async function readValidatedMediaFile(
  rawPath: string,
  policy: DotAgentsMediaIoPolicy,
  fallbackMimeType?: string,
  maxBytes = MAX_LOCAL_READ_BYTES,
): Promise<{ path: string; bytes: Uint8Array; mimeType: string }> {
  const trimmed = rawPath.trim();
  if (!trimmed) throw new Error('DOTAGENTS_MEDIA_PATH_REQUIRED');
  const candidate = isAbsolute(trimmed) ? trimmed : resolve(policy.projectRoot || policy.outputRoot, trimmed);
  const resolvedPath = policy.validateReadPath ? await policy.validateReadPath(candidate) : candidate;
  const info = await stat(resolvedPath);
  if (!info.isFile()) throw new Error(`DOTAGENTS_MEDIA_NOT_A_FILE:${resolvedPath}`);
  if (info.size === 0) throw new Error(`DOTAGENTS_MEDIA_EMPTY_FILE:${resolvedPath}`);
  if (info.size > maxBytes) {
    throw new Error(`DOTAGENTS_MEDIA_FILE_TOO_LARGE: File exceeds limit of ${Math.round(maxBytes / (1024 * 1024))} MiB`);
  }
  const buffer = await readFile(resolvedPath);
  return {
    path: resolvedPath,
    bytes: new Uint8Array(buffer),
    mimeType: inferMimeTypeFromPath(resolvedPath, fallbackMimeType ?? 'application/octet-stream'),
  };
}

const DEFAULT_KIND_EXT: Record<MediaAssetKind, string> = {
  images: '.png',
  audio: '.mp3',
  video: '.mp4',
};

function resolveTargetMediaPath(input: {
  readonly kind: MediaAssetKind;
  readonly ext: string;
  readonly promptHint: string;
  readonly index?: number;
  readonly total?: number;
  readonly outputPath?: string;
  readonly policy: DotAgentsMediaIoPolicy;
}): string {
  const isIndexed = (input.total ?? 1) > 1 && input.index !== undefined;
  const suffix = isIndexed ? `-${(input.index ?? 0) + 1}` : '';
  const rawOut = input.outputPath?.trim();
  if (rawOut) {
    const resolvedBase = isAbsolute(rawOut) ? rawOut : resolve(input.policy.projectRoot || input.policy.outputRoot, rawOut);
    const existingExt = extname(resolvedBase);
    if (isIndexed) {
      const currentExt = existingExt || input.ext;
      const stem = existingExt ? resolvedBase.slice(0, -currentExt.length) : resolvedBase;
      return `${stem}${suffix}${currentExt}`;
    }
    return existingExt ? resolvedBase : `${resolvedBase}${input.ext}`;
  }
  const defaultBaseDir = input.policy.projectRoot
    ? join(input.policy.projectRoot, '.lilka', 'generated', input.kind)
    : join(input.policy.outputRoot, 'generated', input.kind);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const shortId = randomUUID().slice(0, 6);
  return join(defaultBaseDir, `${stamp}-${slugifyMediaHint(input.promptHint)}-${shortId}${suffix}${input.ext}`);
}

export async function saveGeneratedMediaFile(input: {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly kind: MediaAssetKind;
  readonly promptHint: string;
  readonly index?: number;
  readonly total?: number;
  readonly outputPath?: string;
  readonly policy: DotAgentsMediaIoPolicy;
  readonly width?: number;
  readonly height?: number;
  readonly durationSeconds?: number;
}): Promise<DotAgentsGeneratedMediaAsset> {
  const ext = extensionForMimeType(input.mimeType, DEFAULT_KIND_EXT[input.kind]);
  const targetPath = resolveTargetMediaPath({ ...input, ext });
  const validatedPath = input.policy.validateWritePath ? await input.policy.validateWritePath(targetPath) : targetPath;
  await mkdir(dirname(validatedPath), { recursive: true });
  const tempPath = `${validatedPath}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tempPath, input.bytes);
  await rename(tempPath, validatedPath);

  const relBase = input.policy.projectRoot || input.policy.outputRoot;
  const rel = relative(relBase, validatedPath);
  return {
    path: validatedPath,
    relativePath: rel && !rel.startsWith('..') ? rel : validatedPath,
    fileName: basename(validatedPath),
    mimeType: input.mimeType,
    bytes: input.bytes.byteLength,
    ...(input.width !== undefined ? { width: input.width } : {}),
    ...(input.height !== undefined ? { height: input.height } : {}),
    ...(input.durationSeconds !== undefined ? { durationSeconds: input.durationSeconds } : {}),
  };
}

export function combineAbortSignals(primary?: AbortSignal, fallback?: AbortSignal): AbortSignal | undefined {
  if (primary && fallback) {
    return typeof AbortSignal.any === 'function' ? AbortSignal.any([primary, fallback]) : primary;
  }
  return primary ?? fallback;
}
