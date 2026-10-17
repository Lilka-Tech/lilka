import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { resolveLilkaDataDirectory } from '../../../../../../../shared/helpers/lilka-data-directory';

/**
 * Per-app permission policy for Computer Use, modeled on Codex's approach:
 *  - The agent must be allowed to operate a given app before input is sent to it.
 *  - The user can grant "always allow" for an app, which is persisted.
 *  - A hard deny-list blocks apps that could bypass Lilka's own security
 *    (terminals) or let the agent drive Lilka itself. These can never be
 *    always-allowed.
 *
 * Storage is a small JSON allow-list in the user's home dir, injected as a
 * `PermissionStore` so the policy is unit-testable without touching disk.
 */

export type AppPermissionDecision = { allowed: true; reason: 'always-allowed' | 'session-allowed' } | { allowed: false; reason: 'blocked' | 'needs-approval' };

export interface PermissionStore {
  readAllowList(): string[];
  writeAllowList(apps: string[]): void;
}

/**
 * Apps the agent must never drive via Computer Use. Matched case-insensitively
 * as a substring so "Terminal", "iTerm", "iTerm2", "Windows Terminal",
 * "PowerShell", "Command Prompt", and Lilka itself are all covered. Automating
 * a terminal would let the agent bypass shell approval/sandbox policy; driving
 * Lilka would let it approve its own permission prompts.
 */
export const BLOCKED_APP_PATTERNS = ['terminal', 'iterm', 'powershell', 'cmd.exe', 'command prompt', 'console', 'lilka'];

export function isBlockedApp(appName: string): boolean {
  const normalized = appName.trim().toLowerCase();
  if (!normalized) return true;
  return BLOCKED_APP_PATTERNS.some((pattern) => normalized.includes(pattern));
}

/** Default file-backed store at ~/.lilka/computer-use-allowlist.json (mode 0600). */
export class FilePermissionStore implements PermissionStore {
  constructor(private readonly filePath: string = join(resolveLilkaDataDirectory(), 'computer-use-allowlist.json')) {}

  readAllowList(): string[] {
    try {
      const raw = readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.apps) ? parsed.apps.filter((a: unknown): a is string => typeof a === 'string') : [];
    } catch {
      return [];
    }
  }

  writeAllowList(apps: string[]): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify({ apps }), { mode: 0o600 });
  }
}

@Injectable()
export class AppPermissionPolicy {
  /** Apps approved for the current session only (not persisted). */
  private readonly sessionAllowed = new Set<string>();

  constructor(private readonly store: PermissionStore = new FilePermissionStore()) {}

  private normalize(appName: string): string {
    return appName.trim().toLowerCase();
  }

  /** Decide whether the agent may operate `appName` right now. */
  check(appName: string): AppPermissionDecision {
    if (isBlockedApp(appName)) {
      return { allowed: false, reason: 'blocked' };
    }
    const key = this.normalize(appName);
    if (this.store.readAllowList().some((a) => this.normalize(a) === key)) {
      return { allowed: true, reason: 'always-allowed' };
    }
    if (this.sessionAllowed.has(key)) {
      return { allowed: true, reason: 'session-allowed' };
    }
    return { allowed: false, reason: 'needs-approval' };
  }

  /** Grant permission for the current session only. No-op for blocked apps. */
  allowForSession(appName: string): boolean {
    if (isBlockedApp(appName)) return false;
    this.sessionAllowed.add(this.normalize(appName));
    return true;
  }

  /** Persist "always allow" for `appName`. Returns false (and does nothing) for blocked apps. */
  alwaysAllow(appName: string): boolean {
    if (isBlockedApp(appName)) return false;
    const key = this.normalize(appName);
    const current = this.store.readAllowList();
    if (!current.some((a) => this.normalize(a) === key)) {
      this.store.writeAllowList([...current, appName.trim()]);
    }
    return true;
  }

  /** Remove an app from the persisted always-allow list. */
  revoke(appName: string): void {
    const key = this.normalize(appName);
    const next = this.store.readAllowList().filter((a) => this.normalize(a) !== key);
    this.store.writeAllowList(next);
    this.sessionAllowed.delete(key);
  }

  listAlwaysAllowed(): string[] {
    return this.store.readAllowList();
  }
}
