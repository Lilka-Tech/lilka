import { readFile } from 'node:fs/promises';
import path from 'node:path';

// Fresh-data profile only. This does not restrict arbitrary loopback services to a full manifest.
export const BLOCKED_LOCAL_SERVICE_PORTS = Object.freeze([1234, 1235, 3000, 3001, 5173, 11434]);
export const DEFAULT_ENDPOINT_SOURCES = Object.freeze([
  'src/server/lilka/providers/outbound/seed/providers.config.ts',
  'src/server/lilka/knowledge-labs/domain/services/local-embedding-provider.service.ts',
  'src/server/shared/hooks/project-system-one-settings.schema.ts',
  'src/server/lilka/secrets/domain/services/remote-platform-session.service.ts',
  'src/server/lilka/tasks/outbound/adapters/http-cloud-platform.adapter.ts',
  'src/server/lilka/agencies/domain/use-cases/publish-agency-cloud-artifact.use-case.ts',
  'src/server/shared/modules/env/env.port.ts',
  'src/client/lilka/electron/desktop-runtime.ts',
  'src/client/lilka/electron/main.ts',
]);

export function assertInventoriedLocalDefaults(sourceTexts) {
  const endpoints = [];
  for (const { source, text } of sourceTexts) {
    const urls = text.match(/https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?[^'"\s`<>)]*/g) ?? [];
    for (const raw of urls) {
      const url = new URL(raw);
      const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
      if (!BLOCKED_LOCAL_SERVICE_PORTS.includes(port)) throw new Error(`Unreviewed local default port ${port} in ${source}; app launch refused`);
      endpoints.push({ source, origin: url.origin, port });
    }
  }
  return endpoints;
}

export async function verifyBootstrapLocalServices({ workspaceRoot, isolation }) {
  if (!Array.isArray(isolation?.localServicePortsDenied) || BLOCKED_LOCAL_SERVICE_PORTS.some((port) => !isolation.localServicePortsDenied.includes(port)))
    throw new Error('OS denial proof missing for known real local provider/service ports');
  const texts = await Promise.all(DEFAULT_ENDPOINT_SOURCES.map(async (source) => ({ source, text: await readFile(path.join(workspaceRoot, source), 'utf8') })));
  return {
    blockedPorts: BLOCKED_LOCAL_SERVICE_PORTS,
    endpoints: assertInventoriedLocalDefaults(texts),
    limitation:
      'Known defaults denied for fresh isolated data. This is not a general loopback endpoint allowlist; arbitrary local services are not declared isolated.',
  };
}
