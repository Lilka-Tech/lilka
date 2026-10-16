#!/usr/bin/env bun
/**
 * Focused regression for Work Browser (bridge, adapter, tools, journal, WebMCP helpers).
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dir, '../..');
const patterns = [
  'test/unit/client/lilka/electron/work-browser-bridge.test.ts',
  'test/unit/client/lilka/electron/work-browser-snapshot.test.ts',
  'test/unit/client/lilka/electron/work-browser-webmcp.test.ts',
  'test/unit/client/lilka/electron/work-browser-session.test.ts',
  'test/integration/client/lilka/electron/work-browser-bridge-http.integration.test.ts',
  'test/unit/server/lilka/tools/outbound/adapters/work-browser-http.adapter.test.ts',
  'test/unit/server/lilka/tools/outbound/tools/system/work-browser/work-browser.tools.test.ts',
  'test/unit/server/lilka/tools/application/services/work-browser-stream-journal.context.test.ts',
  'test/unit/server/lilka/tools/outbound/adapters/tool-registry.adapter.test.ts',
  'test/unit/server/lilka/modules/agents/domain/services/project-lilkagent.seed.service.test.ts',
  'test/unit/client/lilka/electron/preload.test.ts',
  'test/unit/client/lilka/features/projects/browser/WorkBrowserFavoritesDropdown.dom.test.tsx',
  'test/unit/client/lilka/features/projects/browser/workBrowserFavoritesStorage.test.ts',
  'test/unit/client/lilka/features/projects/browser/WorkBrowserPanel.dom.test.tsx',
];

const result = spawnSync(process.execPath, ['test', ...patterns], {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
});

process.exit(result.status ?? 1);
