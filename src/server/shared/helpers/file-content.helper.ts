import { extname } from 'node:path';
import type { MimeType, MimeTypeFamily } from './mime.helper';
import { MimeHelper } from './mime.helper';

const TEXT_PREVIEW_MIME_TYPES = [
  'application/json',
  'application/xml',
  'application/javascript',
  'application/typescript',
  'application/x-yaml',
] as const satisfies readonly MimeType[];

export class FileContentHelper {
  static readonly urlRegex = /(?:https?:\/\/|www\.)[^\s<>"\]]+/gi;
  static readonly filePathRegex = /(?:file:\/\/|~\/|\.\.?\/|\/)[^\s<>"\]]+\.[a-zA-Z0-9]+/gi;
  static readonly defaultMediaType = MimeHelper.defaultMimeType;
  static readonly textPreviewMimeTypes = new Set<MimeType>(TEXT_PREVIEW_MIME_TYPES);

  static getMediaType(pathOrUrl: string): MimeType {
    const extension = extname(pathOrUrl).toLowerCase();
    return MimeHelper.resolve(extension);
  }

  static toModality(mediaType: string): MimeTypeFamily {
    if (!MimeHelper.isMimeType(mediaType)) {
      throw new Error(`Unsupported MIME type: ${mediaType}`);
    }

    const [family] = mediaType.split('/', 1);
    if (MimeHelper.isMimeTypeFamily(family)) return family;
    throw new Error(`Unsupported MIME type: ${mediaType}`);
  }

  static isTextPreviewable(mediaType: MimeType): boolean {
    return FileContentHelper.toModality(mediaType) === 'text' || FileContentHelper.textPreviewMimeTypes.has(mediaType);
  }
}
