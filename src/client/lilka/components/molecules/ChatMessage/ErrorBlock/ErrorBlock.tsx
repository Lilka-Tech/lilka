import type React from 'react';
import { CollapsibleBlock } from '@/client/lilka/components/molecules/CollapsibleBlock';

export interface ErrorBlockProps {
  message: string;
}

function deriveHeaderLabel(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const first = parsed[0] as { message?: unknown; path?: unknown };
        if (typeof first?.message === 'string' && first.message.length > 0) {
          return `Validação: ${first.message}`;
        }
      }
    } catch {
      // fall through to the raw-string fallback
    }
  }
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { message?: unknown };
      if (typeof parsed?.message === 'string' && parsed.message.length > 0) {
        return parsed.message.slice(0, 160);
      }
    } catch {
      // fall through
    }
  }
  return raw.length > 160 ? `${raw.slice(0, 160)}…` : raw;
}

export const ErrorBlock: React.FC<ErrorBlockProps> = ({ message }) => {
  const label = deriveHeaderLabel(message);
  return (
    <CollapsibleBlock variant="error" icon={'\u26A0'} label={label} defaultCollapsed>
      <pre className="max-h-[320px] select-text overflow-auto whitespace-pre-wrap text-xs text-[var(--on-surface)]">{message}</pre>
    </CollapsibleBlock>
  );
};
