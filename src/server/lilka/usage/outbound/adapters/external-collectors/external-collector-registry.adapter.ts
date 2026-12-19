import { homedir } from 'node:os';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import {
  type ExternalCollectorRunContext,
  type ExternalCollectorRunResult,
  UsageExternalCollectorPort,
} from '../../../domain/contracts/usage-external-collector.port';
import { EXTERNAL_USAGE_SOURCES, UsageSourceKind } from '../../../domain/enums/usage-source-kind.enum';
import { collectAntigravityUsage, resolveAntigravityRoots } from './antigravity-usage.collector';
import { collectClaudeUsage, resolveClaudeProjectsDir } from './claude-usage.collector';
import { collectCodexUsage, resolveCodexSessionDirs } from './codex-usage.collector';
import { pathExists } from './collector-file-utils';
import { collectCursorUsage, resolveCursorStateDbPath } from './cursor-usage.collector';
import { collectGeminiCliUsage, resolveGeminiTmpDir } from './gemini-cli-usage.collector';
import { collectKiloUsage, resolveKiloDbPath } from './kilo-usage.collector';
import { collectKiroUsage, resolveKiroCliDbPath, resolveKiroSessionsDir } from './kiro-usage.collector';
import { collectOpenCodeUsage, resolveOpenCodeDbPath } from './opencode-usage.collector';
import { collectZedUsage, resolveZedThreadsDbPath } from './zed-usage.collector';

type CollectorHandler = (context: ExternalCollectorRunContext) => Promise<ExternalCollectorRunResult>;
type SourceDetector = (homeDir: string) => Promise<boolean>;

async function anyPathExists(paths: string[]): Promise<boolean> {
  const results = await Promise.all(paths.map((p) => pathExists(p)));
  return results.some(Boolean);
}

async function collectFreeAutoUsage(context: ExternalCollectorRunContext): Promise<ExternalCollectorRunResult> {
  const [openCodeResult, kiloResult] = await Promise.all([collectOpenCodeUsage(context, { proxyOnly: true }), collectKiloUsage(context, { proxyOnly: true })]);

  return {
    source: UsageSourceKind.FREE_AUTO,
    events: [...openCodeResult.events, ...kiloResult.events],
    watermarks: [...openCodeResult.watermarks, ...kiloResult.watermarks],
    filesScanned: openCodeResult.filesScanned + kiloResult.filesScanned,
    skipped: openCodeResult.skipped && kiloResult.skipped,
  };
}

const COLLECTOR_HANDLERS: Partial<Record<UsageSourceKind, CollectorHandler>> = {
  [UsageSourceKind.CLAUDE]: collectClaudeUsage,
  [UsageSourceKind.CURSOR]: collectCursorUsage,
  [UsageSourceKind.KIRO]: collectKiroUsage,
  [UsageSourceKind.ANTIGRAVITY]: collectAntigravityUsage,
  [UsageSourceKind.CODEX]: collectCodexUsage,
  [UsageSourceKind.OPENCODE]: (ctx) => collectOpenCodeUsage(ctx, { proxyOnly: false }),
  [UsageSourceKind.KILO]: (ctx) => collectKiloUsage(ctx, { proxyOnly: false }),
  [UsageSourceKind.GEMINI_CLI]: collectGeminiCliUsage,
  [UsageSourceKind.ZED]: collectZedUsage,
  [UsageSourceKind.FREE_AUTO]: collectFreeAutoUsage,
};

const SOURCE_DETECTORS: Partial<Record<UsageSourceKind, SourceDetector>> = {
  [UsageSourceKind.CLAUDE]: (homeDir) => pathExists(resolveClaudeProjectsDir(homeDir)),
  [UsageSourceKind.CURSOR]: async (homeDir) => pathExists(await resolveCursorStateDbPath(homeDir)),
  [UsageSourceKind.KIRO]: async (homeDir) => anyPathExists([resolveKiroSessionsDir(homeDir), await resolveKiroCliDbPath(homeDir)]),
  [UsageSourceKind.ANTIGRAVITY]: (homeDir) => anyPathExists(resolveAntigravityRoots(homeDir).map((root) => join(root, 'brain'))),
  [UsageSourceKind.CODEX]: (homeDir) => anyPathExists(resolveCodexSessionDirs(homeDir)),
  [UsageSourceKind.OPENCODE]: (homeDir) => pathExists(resolveOpenCodeDbPath(homeDir)),
  [UsageSourceKind.KILO]: (homeDir) => pathExists(resolveKiloDbPath(homeDir)),
  [UsageSourceKind.GEMINI_CLI]: (homeDir) => pathExists(resolveGeminiTmpDir(homeDir)),
  [UsageSourceKind.ZED]: async (homeDir) => pathExists(await resolveZedThreadsDbPath(homeDir)),
  [UsageSourceKind.FREE_AUTO]: (homeDir) => anyPathExists([resolveOpenCodeDbPath(homeDir), resolveKiloDbPath(homeDir)]),
};

function isSourceInstalled(source: UsageSourceKind, homeDir: string): Promise<boolean> {
  const detector = SOURCE_DETECTORS[source];
  return detector ? detector(homeDir) : Promise.resolve(false);
}

@Injectable()
export class ExternalCollectorRegistryAdapter extends UsageExternalCollectorPort {
  listSupportedSources(): UsageSourceKind[] {
    return [...EXTERNAL_USAGE_SOURCES];
  }

  async detectInstalledSources(homeDir = homedir()): Promise<UsageSourceKind[]> {
    const checks = await Promise.all(
      EXTERNAL_USAGE_SOURCES.map(async (source) => ({
        source,
        installed: await isSourceInstalled(source, homeDir),
      })),
    );
    return checks.filter((entry) => entry.installed).map((entry) => entry.source);
  }

  collect(context: ExternalCollectorRunContext): Promise<ExternalCollectorRunResult> {
    const handler = COLLECTOR_HANDLERS[context.source];
    if (!handler) {
      return Promise.resolve({
        source: context.source,
        events: [],
        watermarks: [],
        filesScanned: 0,
        skipped: true,
        errorCode: 'UNSUPPORTED_SOURCE',
        errorDetail: `External collector is not registered for source: ${context.source}`,
      });
    }

    return handler(context);
  }
}
