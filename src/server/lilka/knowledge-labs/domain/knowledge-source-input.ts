import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';

export const KNOWLEDGE_TEXT_EXTENSIONS = [
  '.txt',
  '.md',
  '.markdown',
  '.json',
  '.yaml',
  '.yml',
  '.xml',
  '.css',
  '.scss',
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.py',
  '.java',
  '.go',
  '.rs',
  '.sql',
  '.sh',
] as const;
const fileExtensions = new Set<string>([
  ...KNOWLEDGE_TEXT_EXTENSIONS,
  '.html',
  '.htm',
  '.csv',
  '.tsv',
  '.xls',
  '.xlsx',
  '.xlsm',
  '.docx',
  '.pptx',
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.tif',
  '.tiff',
]);

/** Validate syntax before persisting; filesystem/DNS checks run only on explicit processing. */
export function knowledgeSourceUriError(type: KnowledgeSourceType, uri?: string | null): string | null {
  if (!uri?.trim()) return null;
  if (type === KnowledgeSourceType.FILE) {
    const name = uri.split(/[\\/]/).at(-1) ?? '';
    const dot = name.lastIndexOf('.');
    if (!fileExtensions.has(dot > 0 ? name.slice(dot).toLowerCase() : '')) return 'Unsupported Knowledge source file extension';
  }
  if (type === KnowledgeSourceType.URL) {
    try {
      const url = new URL(uri);
      if (!['http:', 'https:'].includes(url.protocol)) return 'URL sources require HTTP or HTTPS';
      if (url.username || url.password) return 'Credentials embedded in source URLs are not allowed';
    } catch {
      return 'URL sources require a valid HTTP or HTTPS URL';
    }
  }
  return null;
}
