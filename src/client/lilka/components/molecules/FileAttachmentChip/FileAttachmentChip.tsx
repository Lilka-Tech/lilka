import type React from 'react';
import { cn } from '@/client/lilka/lib/utils';

interface FileAttachmentChipProps {
  name: string;
  extension: string;
  onRemove?: () => void;
}

const ICON_MAP: Record<string, string> = {
  png: '\u{1F5BC}\uFE0F',
  jpg: '\u{1F5BC}\uFE0F',
  jpeg: '\u{1F5BC}\uFE0F',
  gif: '\u{1F5BC}\uFE0F',
  svg: '\u{1F5BC}\uFE0F',
  webp: '\u{1F5BC}\uFE0F',
  pdf: '\u{1F4C4}',
  doc: '\u{1F4C4}',
  docx: '\u{1F4C4}',
  ppt: '\u{1F4C4}',
  pptx: '\u{1F4C4}',
  xls: '\u{1F4C4}',
  xlsx: '\u{1F4C4}',
  csv: '\u{1F4CA}',
  yaml: '\u{1F4CA}',
  yml: '\u{1F4CA}',
  xml: '\u{1F4CA}',
  txt: '\u{1F4DD}',
  md: '\u{1F4DD}',
};

const CODE_EXTENSIONS = new Set([
  'js',
  'ts',
  'jsx',
  'tsx',
  'py',
  'java',
  'c',
  'cpp',
  'h',
  'html',
  'css',
  'scss',
  'json',
  'go',
  'rs',
  'rb',
  'sh',
]);

function getIcon(extension: string): string {
  if (CODE_EXTENSIONS.has(extension)) return '</>';
  return ICON_MAP[extension] ?? '\u{1F4CE}';
}

export const FileAttachmentChip: React.FC<FileAttachmentChipProps> = ({
  name,
  extension,
  onRemove,
}) => {
  const icon = getIcon(extension);
  const isTextIcon = icon === '</>';

  return (
    <span className="inline-flex max-w-[250px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--outline)] bg-[var(--surface-container-high)] px-2 py-1 text-xs text-[var(--on-surface)]">
      <span
        className={cn('flex-shrink-0 text-sm', isTextIcon && 'font-mono text-xs font-semibold')}
      >
        {icon}
      </span>
      <span className="overflow-hidden text-ellipsis whitespace-nowrap" title={name}>
        {name}
      </span>
      {onRemove && (
        <button
          type="button"
          className="flex-shrink-0 border-none bg-transparent p-0 text-xs leading-none text-inherit opacity-60 hover:opacity-100 cursor-pointer"
          onClick={onRemove}
          aria-label={`Remover ${name}`}
        >
          {'\u2715'}
        </button>
      )}
    </span>
  );
};
