import type React from 'react';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { ComposerAttachmentChip } from '@/client/lilka/components/molecules/ComposerAttachmentChip';
import { t as uiText } from '@/client/lilka/i18n';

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
  const displayName = name.trim() || uiText('components.unnamed.file.959d4a');
  const displayExtension = extension?.trim().replace(/^\./u, '').toLowerCase();

  return (
    <ComposerAttachmentChip
      icon={iconForExtension(displayExtension)}
      title={displayName}
      subtitle={displayExtension ? `.${displayExtension}` : undefined}
      onRemove={onRemove}
      removeAriaLabel={uiText('components.remove.attachment.e97f15', { value0: displayName })}
    />
  );
};
