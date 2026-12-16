import { describe, expect, it } from 'bun:test';
import { customToolDigest } from '@/server/shared/helpers/custom-tool-digest.helper';
import { ToolArtifactV1Schema } from '@/server/shared/schemas/custom-tool.schema';

const permissions = {
  network: { hosts: [], allowPrivate: false },
  filesystem: 'none' as const,
  subprocess: false,
  secrets: [],
  limits: {},
};
const compatibility = { platforms: ['darwin' as const], enforcement: { darwin: 'degraded' as const } };

describe('custom tool artifacts', () => {
  it('produces a deterministic digest independent of object key order', () => {
    const base = ToolArtifactV1Schema.parse({
      schemaVersion: 1,
      type: 'tool',
      ref: 'local.echo',
      name: 'Echo',
      runtimeName: 'echo_custom',
      description: 'Echoes JSON.',
      version: '1.0.0',
      inputSchema: { type: 'object', properties: { message: { type: 'string' } } },
      executor: { type: 'script', runtime: 'typescript', entrypoint: 'index.ts', files: { 'index.ts': 'console.log("{}")' } },
      permissions,
      compatibility,
    });
    expect(customToolDigest(base)).toBe(customToolDigest({ ...base, inputSchema: { properties: { message: { type: 'string' } }, type: 'object' } }));
  });

  it('rejects invalid runtime names and composition cycles', () => {
    expect(() =>
      ToolArtifactV1Schema.parse({
        schemaVersion: 1,
        type: 'tool',
        ref: 'local.bad',
        name: 'Bad',
        runtimeName: 'not valid',
        description: 'Bad.',
        version: '1.0.0',
        inputSchema: {},
        executor: { type: 'http', url: 'https://example.com', method: 'GET' },
        permissions,
        compatibility,
      }),
    ).toThrow();
    expect(() =>
      ToolArtifactV1Schema.parse({
        schemaVersion: 1,
        type: 'tool',
        ref: 'local.cycle',
        name: 'Cycle',
        runtimeName: 'cycle',
        description: 'Cycle.',
        version: '1.0.0',
        inputSchema: {},
        executor: {
          type: 'composition',
          nodes: [
            { id: 'a', toolRef: 'local.a', dependsOn: ['b'], retries: 0 },
            { id: 'b', toolRef: 'local.b', dependsOn: ['a'], retries: 0 },
          ],
        },
        permissions,
        compatibility,
      }),
    ).toThrow(/acyclic/i);
  });
});
