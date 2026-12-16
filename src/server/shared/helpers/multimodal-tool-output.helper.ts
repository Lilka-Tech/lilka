export type ExtractedImageMedia = {
  data: string;
  mimeType: string;
};

export type MediaExtractionResult = {
  images: ExtractedImageMedia[];
  sanitizedPayload: unknown;
};

const DATA_URL_IMAGE_RE = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/;
const MAX_EXTRACTED_IMAGES = 4;
const MAX_TOTAL_IMAGE_BASE64_CHARS = 8 * 1024 * 1024;

function parseImageDataUrl(value: string): ExtractedImageMedia | null {
  if (value.length < 32 || !value.startsWith('data:image/')) return null;
  const match = DATA_URL_IMAGE_RE.exec(value);
  if (!match) return null;
  const rawMime = match[1];
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const data = match[2].replace(/\s+/g, '');
  if (!data) return null;
  return { mimeType, data };
}

/**
 * Recursively finds image payloads (`dataUrl`, `__lilkaMedia`) inside any tool
 * result, extracts them as binary base64 image blocks, and replaces the raw
 * base64 strings in the companion metadata payload so models receive real visual
 * input instead of giant truncated JSON strings.
 */
export function extractImageMedia(output: unknown): MediaExtractionResult {
  const images: ExtractedImageMedia[] = [];
  let totalChars = 0;

  const pushImage = (img: ExtractedImageMedia): number | null => {
    if (images.length >= MAX_EXTRACTED_IMAGES) return null;
    if (totalChars + img.data.length > MAX_TOTAL_IMAGE_BASE64_CHARS) return null;
    totalChars += img.data.length;
    images.push(img);
    return images.length - 1;
  };

  const walk = (node: unknown, depth: number): unknown => {
    if (depth > 8 || node === null || node === undefined) return node;
    if (typeof node === 'string') {
      const parsed = parseImageDataUrl(node);
      if (parsed) {
        const index = pushImage(parsed);
        if (index !== null) return `[image:${index} ${parsed.mimeType}]`;
      }
      return node;
    }
    if (Array.isArray(node)) {
      return node.map((item) => walk(item, depth + 1));
    }
    if (typeof node === 'object') {
      const record = node as Record<string, unknown>;
      if (Array.isArray(record.__lilkaMedia)) {
        for (const item of record.__lilkaMedia) {
          if (item && typeof item === 'object') {
            const media = item as { data?: unknown; mimeType?: unknown; dataUrl?: unknown };
            if (typeof media.dataUrl === 'string') {
              const parsed = parseImageDataUrl(media.dataUrl);
              if (parsed) pushImage(parsed);
            } else if (typeof media.data === 'string' && typeof media.mimeType === 'string' && media.mimeType.startsWith('image/')) {
              pushImage({ data: media.data, mimeType: media.mimeType });
            }
          }
        }
        const { __lilkaMedia: _omitted, ...rest } = record;
        return walk(rest, depth + 1);
      }
      if (typeof record.dataUrl === 'string') {
        const parsed = parseImageDataUrl(record.dataUrl);
        if (parsed) {
          const index = pushImage(parsed);
          if (index !== null) {
            const clone: Record<string, unknown> = {};
            for (const [key, value] of Object.entries(record)) {
              if (key === 'dataUrl') continue;
              clone[key] = walk(value, depth + 1);
            }
            clone.imageIndex = index;
            return clone;
          }
        }
      }
      const next: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(record)) {
        next[key] = walk(value, depth + 1);
      }
      return next;
    }
    return node;
  };

  const sanitizedPayload = walk(output, 0);
  return { images, sanitizedPayload };
}

/** Converts any tool result into an AI SDK v6 `toModelOutput` envelope with real image parts when present. */
export function toAiSdkMultimodalOutput(output: unknown): { type: 'text'; value: string } | { type: 'content'; value: Array<Record<string, unknown>> } {
  const { images, sanitizedPayload } = extractImageMedia(output);
  if (images.length === 0) {
    return {
      type: 'text',
      value: typeof output === 'string' ? output : JSON.stringify(output ?? null),
    };
  }
  const parts: Array<Record<string, unknown>> = images.map((img) => ({
    type: 'image',
    data: img.data,
    mimeType: img.mimeType,
  }));
  const textSummary = typeof sanitizedPayload === 'string' ? sanitizedPayload : JSON.stringify(sanitizedPayload ?? null);
  if (textSummary && textSummary !== '{}' && textSummary !== 'null') {
    parts.push({ type: 'text', text: textSummary });
  }
  return { type: 'content', value: parts };
}

/** Converts any tool result into MCP `tools/call` content blocks (`image` + `text`) for ACP agents. */
export function toMcpToolContentBlocks(output: unknown): Array<{ type: 'image'; data: string; mimeType: string } | { type: 'text'; text: string }> {
  const { images, sanitizedPayload } = extractImageMedia(output);
  if (images.length === 0) {
    const text = typeof output === 'string' ? output : JSON.stringify(output ?? null, null, 2);
    return [{ type: 'text', text }];
  }
  const blocks: Array<{ type: 'image'; data: string; mimeType: string } | { type: 'text'; text: string }> = images.map((img) => ({
    type: 'image',
    data: img.data,
    mimeType: img.mimeType,
  }));
  const text = typeof sanitizedPayload === 'string' ? sanitizedPayload : JSON.stringify(sanitizedPayload ?? null, null, 2);
  if (text && text !== '{}' && text !== 'null') {
    blocks.push({ type: 'text', text });
  }
  return blocks;
}
