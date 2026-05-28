export type MimeTypeFamily = 'text' | 'application' | 'image' | 'audio' | 'video';
export type MimeType = `${MimeTypeFamily}/${string}`;

const DEFAULT_MIME_TYPE: MimeType = 'application/octet-stream';

const MIME_MAP: Record<string, MimeType> = {
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.ts': 'application/typescript',
  '.py': 'text/x-python',
  '.java': 'text/x-java',
  '.c': 'text/x-c',
  '.cpp': 'text/x-c++src',
  '.h': 'text/x-csrc',
  '.scss': 'text/x-scss',
  '.csv': 'text/csv',
  '.yaml': 'application/x-yaml',
  '.yml': 'application/x-yaml',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.zip': 'application/zip',
  '.tar': 'application/x-tar',
  '.gz': 'application/gzip',
  '.webm': 'video/webm',
};

const MIME_TYPE_FAMILIES: readonly MimeTypeFamily[] = ['text', 'application', 'image', 'audio', 'video'];

export class MimeHelper {
  static readonly defaultMimeType = DEFAULT_MIME_TYPE;
  static readonly mimeTypeMap = MIME_MAP;
  static readonly mimeTypeFamilies = MIME_TYPE_FAMILIES;

  static resolve(extension: string): MimeType {
    return MIME_MAP[extension] ?? MimeHelper.defaultMimeType;
  }

  static normalize(value: string | null | undefined): MimeType {
    const normalized = value?.trim().toLowerCase();
    if (!normalized) return MimeHelper.defaultMimeType;
    return MimeHelper.isMimeType(normalized) ? normalized : MimeHelper.defaultMimeType;
  }

  static isMimeType(value: string): value is MimeType {
    const [family, subtype] = value.split('/', 2);
    return !!subtype && MimeHelper.isMimeTypeFamily(family);
  }

  static isMimeTypeFamily(value: string): value is MimeTypeFamily {
    return (MimeHelper.mimeTypeFamilies as readonly string[]).includes(value);
  }
}
