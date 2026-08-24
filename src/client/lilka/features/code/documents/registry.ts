import { extensionOf, guessMimeType } from './mime';
import { codeStrategy } from './strategies/code/code.strategy';
import { fallbackStrategy } from './strategies/fallback/fallback.strategy';
import { htmlStrategy } from './strategies/html/html.strategy';
import { imageStrategy } from './strategies/image/image.strategy';
import { markdownStrategy } from './strategies/markdown/markdown.strategy';
import { mediaStrategy } from './strategies/media/media.strategy';
import { pdfStrategy } from './strategies/pdf/pdf.strategy';
import { presentationStrategy } from './strategies/presentation/presentation.strategy';
import { spreadsheetStrategy } from './strategies/spreadsheet/spreadsheet.strategy';
import { wordStrategy } from './strategies/word/word.strategy';
import type { DocumentDescriptor, DocumentViewerStrategy } from './types';

/**
 * Ordered list of file-type strategies. Register a new one here (or via
 * {@link registerViewerStrategy}) to teach the workspace a new document kind
 * without touching the host or the editor area.
 */
const strategies: DocumentViewerStrategy[] = [
  imageStrategy,
  mediaStrategy,
  pdfStrategy,
  spreadsheetStrategy,
  wordStrategy,
  presentationStrategy,
  markdownStrategy,
  htmlStrategy,
  codeStrategy,
  fallbackStrategy,
];

/** Adds a strategy at runtime (e.g. future plugin surfaces). */
export function registerViewerStrategy(strategy: DocumentViewerStrategy): void {
  strategies.push(strategy);
}

/** Returns a snapshot of the registered strategies, highest priority first. */
export function listViewerStrategies(): DocumentViewerStrategy[] {
  return [...strategies].sort((a, b) => b.priority - a.priority);
}

/** Builds an immutable descriptor for a workspace path. */
export function buildDocumentDescriptor(path: string, sizeBytes?: number): DocumentDescriptor {
  const normalized = path.replace(/[\\/]+$/, '');
  const idx = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  const name = idx >= 0 ? normalized.slice(idx + 1) : normalized;
  return {
    path,
    name,
    extension: extensionOf(path),
    mimeType: guessMimeType(path),
    sizeBytes,
  };
}

/**
 * Resolves the best strategy for a descriptor: the highest-priority strategy
 * whose `matches` predicate returns true. `fallbackStrategy` always matches, so
 * a result is guaranteed.
 */
export function resolveViewerStrategy(descriptor: DocumentDescriptor): DocumentViewerStrategy {
  let best: DocumentViewerStrategy | null = null;
  for (const strategy of strategies) {
    if (!strategy.matches(descriptor)) continue;
    if (!best || strategy.priority > best.priority) best = strategy;
  }
  return best ?? fallbackStrategy;
}
