import type { ComponentType, LazyExoticComponent } from 'react';
import type { IconName } from '@/client/lilka/components/atoms/Icon';

/**
 * How the {@link DocumentViewerHost} should fetch the file contents before
 * handing them to a viewer component.
 *
 * - `monaco-text`: handled directly by the Monaco editor slot (code/text).
 * - `text`: read as UTF-8 string via `filesystemRouter.readFile`.
 * - `asset-url`: no preload; the viewer consumes `ctx.assetUrl` directly
 *   (`<img>`, `<video>`, pdf.js by URL, ...).
 * - `array-buffer`: fetched from the asset URL and delivered as an
 *   `ArrayBuffer` (xlsx, docx, pptx parsers).
 * - `binary-base64`: read via `filesystemRouter.readFileBinary` (small files
 *   that need base64, e.g. multimodal AI attachments).
 * - `none`: no preload at all (fallback / metadata-only viewers).
 */
export type DocumentLoadMode = 'monaco-text' | 'text' | 'asset-url' | 'array-buffer' | 'binary-base64' | 'none';

/** Immutable description of the file being opened. */
export interface DocumentDescriptor {
  path: string;
  name: string;
  /** Lowercase extension including the leading dot, e.g. `.pdf`. Empty when none. */
  extension: string;
  mimeType: string;
  sizeBytes?: number;
}

/** AI affordances exposed to viewers so any format can be assisted by the app IA. */
export interface DocumentViewerAi {
  /** Adds a selection/snippet to the chat composer as a fenced code block. */
  addSelectionToChat(text: string, label?: string): void;
  /** Opens the chat and pre-fills a prompt, optionally attaching this file. */
  compose(prompt: string, options?: { attachmentPath?: string }): void;
  /** Attaches this file to the chat context as `@path`. */
  attachToChat(path?: string): void;
}

/** Runtime context handed to every viewer component. */
export interface DocumentViewerContext {
  descriptor: DocumentDescriptor;
  projectRoot?: string;
  /** HTTP URL that streams the file (Range-enabled). */
  assetUrl: string;
  /** Preloaded payload, shaped by the strategy `loadMode`. */
  data: string | ArrayBuffer | null;
  editable: boolean;
  isDirty: boolean;
  markDirty(dirty: boolean): void;
  /** Persists text content back to disk (editable viewers only). */
  save(content: string): Promise<void>;
  /** Persists binary content back to disk (office/spreadsheet editors). */
  saveBinary(bytes: Uint8Array): Promise<void>;
  /** Forces the file to reopen in the Monaco text editor (fallback viewers). */
  requestOpenAsText?: () => void;
  ai: DocumentViewerAi;
}

export interface DocumentViewerProps {
  ctx: DocumentViewerContext;
}

/** Contextual AI action surfaced in the viewer toolbar. */
export interface DocumentAiAction {
  id: string;
  label: string;
  icon?: IconName;
  /** Builds the prompt sent to the chat composer. */
  buildPrompt(ctx: DocumentViewerContext): string;
}

/**
 * A file-type strategy. Register one per format to make the workspace handle a
 * new document kind without touching the host or the editor area.
 */
export interface DocumentViewerStrategy {
  id: string;
  title: string;
  /** Resolution order — higher wins when multiple strategies match. */
  priority: number;
  /** Predicate deciding whether this strategy handles the descriptor. */
  matches(descriptor: DocumentDescriptor): boolean;
  loadMode: DocumentLoadMode;
  editable: boolean;
  /** Icon shown in the viewer toolbar / tab affordances. */
  icon: IconName;
  /** Soft size limit; above it the host warns before loading. */
  maxRecommendedBytes?: number;
  /** Lazy-loaded React component that renders the document. */
  component: LazyExoticComponent<ComponentType<DocumentViewerProps>>;
  /** Default AI actions offered for this format. */
  aiActions?: DocumentAiAction[];
}
