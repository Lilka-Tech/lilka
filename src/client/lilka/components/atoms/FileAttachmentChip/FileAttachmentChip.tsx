import type React from 'react';
import './FileAttachmentChip.css';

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
    <span className="file-attachment-chip">
      <span
        className={`file-attachment-chip__icon ${isTextIcon ? 'file-attachment-chip__icon--code' : ''}`}
      >
        {icon}
      </span>
      <span className="file-attachment-chip__name" title={name}>
        {name}
      </span>
      {onRemove && (
        <button
          type="button"
          className="file-attachment-chip__remove"
          onClick={onRemove}
          aria-label={`Remover ${name}`}
        >
          {'\u2715'}
        </button>
      )}
    </span>
  );
};
