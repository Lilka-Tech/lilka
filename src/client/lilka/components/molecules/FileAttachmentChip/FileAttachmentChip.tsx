import type React from 'react';
import { ComposerAttachmentChip } from '@/client/lilka/components/molecules/ComposerAttachmentChip';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';

interface FileAttachmentChipProps {
  name: string;
  extension?: string;
  onRemove?: () => void;
}

const CODE_EXTENSIONS = new Set([
  'c',
  'cpp',
  'css',
  'go',
  'html',
  'java',
  'js',
  'json',
  'jsx',
  'kt',
  'md',
  'py',
  'rb',
  'rs',
  'scss',
  'sh',
  'sql',
  'swift',
  'ts',
  'tsx',
  'vue',
  'xml',
  'yaml',
  'yml',
]);

const IMAGE_EXTENSIONS = new Set(['gif', 'heic', 'jpeg', 'jpg', 'png', 'svg', 'webp']);

function iconForExtension(extension?: string): IconName {
  const normalized = extension?.trim().replace(/^\./u, '').toLowerCase();
  if (!normalized) return 'File';
  if (IMAGE_EXTENSIONS.has(normalized)) return 'Image';
  if (CODE_EXTENSIONS.has(normalized)) return 'Code';
  return 'File';
}

export const FileAttachmentChip: React.FC<FileAttachmentChipProps> = ({ name, extension, onRemove }) => {
  const displayName = name.trim() || 'Arquivo sem nome';
  const displayExtension = extension?.trim().replace(/^\./u, '').toLowerCase();

  return (
    <ComposerAttachmentChip
      icon={iconForExtension(displayExtension)}
      title={displayName}
      subtitle={displayExtension ? `.${displayExtension}` : undefined}
      onRemove={onRemove}
      removeAriaLabel={`Remover anexo ${displayName}`}
    />
  );
};
