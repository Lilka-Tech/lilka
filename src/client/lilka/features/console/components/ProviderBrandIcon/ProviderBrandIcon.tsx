import type { ReactNode } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import styles from './ProviderBrandIcon.module.css';

const LOCAL_PROVIDERS = new Set(['ollama', 'lmstudio', 'llamacpp', 'vllm', 'whisper-local', 'local-onnx', 'laya-local']);

function normalizeKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/-account$/, '');
}

function initialsFor(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .split(/[\s-]+/)
    .filter(Boolean);
  if (cleaned.length >= 2) return `${cleaned[0][0]}${cleaned[1][0]}`.toUpperCase();
  const single = cleaned[0] ?? name.trim();
  return single.slice(0, 2).toUpperCase() || 'PR';
}

function brandGlyph(key: string): ReactNode | null {
  switch (key) {
    case 'openai':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" aria-hidden="true">
          <path d="M8 1.8 13.4 4.9v6.2L8 14.2 2.6 11.1V4.9L8 1.8Z" />
          <path d="M8 5.1 10.6 6.6v3L8 11.1 5.4 9.6v-3L8 5.1Z" />
        </svg>
      );
    case 'anthropic':
      return (
        <svg
          viewBox="0 0 16 16"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 13 6.8 3h1.8L12.4 13" />
          <path d="M4.8 9.6h5.8" />
        </svg>
      );
    case 'google':
    case 'google-vertex':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true">
          <path d="M8 1.2c.4 3.4 3.4 6.4 6.8 6.8-3.4.4-6.4 3.4-6.8 6.8-.4-3.4-3.4-6.4-6.8-6.8 3.4-.4 6.4-3.4 6.8-6.8Z" />
        </svg>
      );
    case 'openrouter':
      return (
        <svg
          viewBox="0 0 16 16"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M2 8h4l3-4h5" />
          <path d="M6 8l3 4h5" />
          <path d="M12.2 2.4 14 4l-1.8 1.6" />
          <path d="M12.2 10.4 14 12l-1.8 1.6" />
        </svg>
      );
    case 'groq':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" aria-hidden="true">
          <path d="M11.6 4.4A5 5 0 1 0 13 8H8.4" />
        </svg>
      );
    case 'mistral':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true">
          <rect x="2" y="2.5" width="2.4" height="2.4" />
          <rect x="11.6" y="2.5" width="2.4" height="2.4" />
          <rect x="2" y="5.5" width="4.8" height="2.4" />
          <rect x="9.2" y="5.5" width="4.8" height="2.4" />
          <rect x="2" y="8.5" width="12" height="2.4" />
          <rect x="2" y="11.5" width="2.4" height="2" />
          <rect x="6.8" y="11.5" width="2.4" height="2" />
          <rect x="11.6" y="11.5" width="2.4" height="2" />
        </svg>
      );
    case 'deepseek':
      return (
        <svg
          viewBox="0 0 16 16"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="5.5" />
          <path d="M5.2 8.2c1.2-2.2 4.4-2.2 5.6 0-1.2 2.2-4.4 2.2-5.6 0Z" />
          <circle cx="8" cy="8" r="1" fill="currentColor" />
        </svg>
      );
    case 'cloudflare':
      return (
        <svg
          viewBox="0 0 16 16"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4.2 12h7.9a2.4 2.4 0 0 0 .3-4.8A3.8 3.8 0 0 0 5.3 6a2.8 2.8 0 0 0-1.1 6Z" />
        </svg>
      );
    case 'github-copilot':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" aria-hidden="true">
          <path d="M3.2 9.5V6.8C3.2 4.5 5.2 3 8 3s4.8 1.5 4.8 3.8v2.7c0 1.9-2 3-4.8 3s-4.8-1.1-4.8-3Z" />
          <circle cx="6.2" cy="7.8" r="0.9" fill="currentColor" />
          <circle cx="9.8" cy="7.8" r="0.9" fill="currentColor" />
        </svg>
      );
    case 'grok':
    case 'xai':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M3.5 3.5 12.5 12.5" />
          <path d="M12.5 3.5 3.5 12.5" />
        </svg>
      );
    case 'cohere':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <circle cx="5.2" cy="6.2" r="2.6" />
          <circle cx="10.8" cy="9.8" r="2.6" />
        </svg>
      );
    case 'nvidia-nim':
      return (
        <svg
          viewBox="0 0 16 16"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M2 8.2c2-3.8 10-3.8 12 0-2 3.8-10 3.8-12 0Z" />
          <path d="M5.5 8.2c1-1.7 4-1.7 5 0-1 1.7-4 1.7-5 0Z" />
        </svg>
      );
    case 'azure':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
          <path d="M2.2 12.5 7 3l3 6.2-3.8 3.3H2.2Z" />
          <path d="M8.5 5.4 13.8 12.5H9.2L7 8.8l1.5-3.4Z" />
        </svg>
      );
    case 'bedrock':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" aria-hidden="true">
          <path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5L8 1.8Z" />
          <path d="M2.5 5 8 8.1 13.5 5M8 8.1v6.1" />
        </svg>
      );
    case 'perplexity':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" aria-hidden="true">
          <path d="M8 2v12M3.5 5.5l4.5 2.5 4.5-2.5M3.5 10.5 8 8l4.5 2.5M3.5 5.5v5M12.5 5.5v5" />
        </svg>
      );
    case 'huggingface':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" aria-hidden="true">
          <circle cx="8" cy="8" r="5.6" />
          <circle cx="6.2" cy="6.8" r="0.6" fill="currentColor" />
          <circle cx="9.8" cy="6.8" r="0.6" fill="currentColor" />
          <path d="M5.6 9.8a3.1 3.1 0 0 0 4.8 0" />
        </svg>
      );
    case 'fireworks':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" aria-hidden="true">
          <path d="M8 1.8v3.1M8 11.1v3.1M1.8 8h3.1M11.1 8h3.1M3.6 3.6l2.2 2.2M10.2 10.2l2.2 2.2M12.4 3.6l-2.2 2.2M5.8 10.2l-2.2 2.2" />
        </svg>
      );
    case 'together':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <circle cx="5.4" cy="5.4" r="2.2" />
          <circle cx="10.6" cy="5.4" r="2.2" />
          <circle cx="5.4" cy="10.6" r="2.2" />
          <circle cx="10.6" cy="10.6" r="2.2" />
        </svg>
      );
    case 'replicate':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="square" aria-hidden="true">
          <path d="M3 3h10M3 6.5h10v6.5" />
          <path d="M6.5 10H10v3" />
        </svg>
      );
    case 'cerebras':
    case 'sambanova':
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" aria-hidden="true">
          <rect x="4" y="4" width="8" height="8" rx="1.5" />
          <path d="M6.5 1.8v2.2M9.5 1.8v2.2M6.5 12v2.2M9.5 12v2.2M1.8 6.5H4M1.8 9.5H4M12 6.5h2.2M12 9.5h2.2" />
        </svg>
      );
    case 'kilo-gateway':
      return (
        <svg
          viewBox="0 0 16 16"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4.2 2.8v10.4M11.8 2.8 5.2 8l6.6 5.2" />
        </svg>
      );
    case 'ovhcloud':
      return (
        <svg
          viewBox="0 0 16 16"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M2.2 12.2 6.2 3.8h3.4l-2.4 5.4h2.1l-1.9 3H2.2Z" />
          <path d="M12.2 4.6 13.8 8l-2 4.2" />
        </svg>
      );
    case 'opencode':
    case 'opencode-zen':
      return (
        <svg
          viewBox="0 0 16 16"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M5.5 4.2 2.2 8l3.3 3.8M10.5 4.2 13.8 8l-3.3 3.8" />
        </svg>
      );
    case 'typesafe':
      return (
        <svg
          viewBox="0 0 16 16"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M8 2 13 4.2v4.1c0 2.9-2.1 5-5 5.7-2.9-.7-5-2.8-5-5.7V4.2L8 2Z" />
          <path d="m5.8 8.1 1.5 1.5 3-3.2" />
        </svg>
      );
    default:
      return null;
  }
}

export interface ProviderBrandIconProps {
  name: string;
  isLocal?: boolean;
  isCustom?: boolean;
  size?: 'sm' | 'md';
}

export function ProviderBrandIcon({ name, isLocal = false, isCustom = false, size = 'md' }: ProviderBrandIconProps) {
  const key = normalizeKey(name);
  const local = isLocal || LOCAL_PROVIDERS.has(key);
  const glyph = brandGlyph(key);
  const tileClass = [styles.tile, size === 'sm' ? styles.tileSm : '', local ? styles.tileLocal : '', isCustom && !glyph ? styles.tileCustom : '']
    .filter(Boolean)
    .join(' ');

  if (glyph) {
    return (
      <span className={tileClass} aria-hidden="true">
        {glyph}
      </span>
    );
  }

  if (local) {
    return (
      <span className={tileClass} aria-hidden="true">
        <Icon name="HardDrive" size="sm" />
      </span>
    );
  }

  if (isCustom) {
    return (
      <span className={tileClass} aria-hidden="true">
        <Icon name="Web" size="sm" />
      </span>
    );
  }

  return (
    <span className={tileClass} aria-hidden="true">
      <span className={styles.monogram}>{initialsFor(name)}</span>
    </span>
  );
}
