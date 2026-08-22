import type { BrowseSessionEntity } from '../entities/browse-session.entity';
import type { BrowseCliResult } from '../types/browse-session.types';

/**
 * Port for browser CLI operations. Concrete adapters live in outbound.
 */
export abstract class BrowseCliPort {
  abstract doctor(abortSignal?: AbortSignal): Promise<BrowseCliResult>;
  abstract status(session: BrowseSessionEntity, abortSignal?: AbortSignal): Promise<BrowseCliResult>;
  abstract stop(session: BrowseSessionEntity, abortSignal?: AbortSignal): Promise<BrowseCliResult>;
  abstract open(
    session: BrowseSessionEntity,
    url: string,
    options?: { wait?: string; headed?: boolean; timeoutMs?: number },
    abortSignal?: AbortSignal,
  ): Promise<BrowseCliResult>;
  abstract snapshot(
    session: BrowseSessionEntity,
    options?: { compact?: boolean; filter?: string; maxDepth?: number; timeoutMs?: number },
    abortSignal?: AbortSignal,
  ): Promise<BrowseCliResult>;
  abstract click(session: BrowseSessionEntity, target: string, abortSignal?: AbortSignal): Promise<BrowseCliResult>;
  abstract fill(
    session: BrowseSessionEntity,
    target: string,
    value: string,
    options?: { pressEnter?: boolean },
    abortSignal?: AbortSignal,
  ): Promise<BrowseCliResult>;
  abstract type(session: BrowseSessionEntity, text: string, abortSignal?: AbortSignal): Promise<BrowseCliResult>;
  abstract press(session: BrowseSessionEntity, key: string, abortSignal?: AbortSignal): Promise<BrowseCliResult>;
  abstract select(session: BrowseSessionEntity, target: string, value: string, abortSignal?: AbortSignal): Promise<BrowseCliResult>;
  abstract wait(
    session: BrowseSessionEntity,
    target: string,
    options?: { timeoutMs?: number; state?: string },
    abortSignal?: AbortSignal,
  ): Promise<BrowseCliResult>;
  abstract get(session: BrowseSessionEntity, field: string, target?: string, abortSignal?: AbortSignal): Promise<BrowseCliResult>;
  abstract screenshot(
    session: BrowseSessionEntity,
    options?: { target?: string; fullPage?: boolean; format?: string; quality?: number },
    abortSignal?: AbortSignal,
  ): Promise<{ type: 'image'; mimeType: string; data: string; path: string }>;
  abstract tab(session: BrowseSessionEntity, action: 'list' | 'new' | 'switch' | 'close', value?: string, abortSignal?: AbortSignal): Promise<BrowseCliResult>;
  abstract network(session: BrowseSessionEntity, action: 'on' | 'off' | 'path' | 'clear', abortSignal?: AbortSignal): Promise<BrowseCliResult>;
  abstract skills(action: 'list' | 'find' | 'add', query?: string, abortSignal?: AbortSignal): Promise<BrowseCliResult>;
  abstract assertInstalled(): Promise<void>;
}
