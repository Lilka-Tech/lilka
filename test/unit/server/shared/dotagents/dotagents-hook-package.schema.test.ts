import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  DotAgentsHookBindingsSchema,
  DotAgentsHookBundleSchema,
  DotAgentsHookLockfileSchema,
  hookBundleDigest,
  isRelativeHookPackagePath,
  parseHookBindingsYaml,
  parseHookBundleYaml,
  parseHookLockfileYaml,
  serializeHookBindingsYaml,
  serializeHookBundleYaml,
  serializeHookLockfileYaml,
} from '@/server/shared/dotagents/dotagents-hook-package.schema';

const DIGEST_A = `sha256:${'a'.repeat(64)}`;
const DIGEST_B = `sha256:${'b'.repeat(64)}`;

describe('DotAgents hook package manifests (bundle.yaml, bindings.yaml, hooks.lock.yaml)', () => {
  it('applies bundle defaults, keeps passthrough keys, and requires at least one hook', () => {
    const bundle = DotAgentsHookBundleSchema.parse({
      name: 'core-hooks',
      version: '1.0.0',
      hooks: [{ name: 'pre-edit', file: 'hooks/pre-edit.yaml' }],
      x_vendor: 'kept',
    });
    expect(bundle.schema).toBe(1);
    expect(bundle.description).toBe('');
    expect(bundle.dialect).toBe('dotagents');
    expect(bundle.capabilities).toEqual([]);
    expect(bundle.files).toEqual([]);
    expect(bundle.tags).toEqual([]);
    expect(bundle.requires).toBeUndefined();
    expect(bundle.publisher).toBeUndefined();
    expect(bundle.license).toBeUndefined();
    expect((bundle as Record<string, unknown>).x_vendor).toBe('kept');

    expect(() => DotAgentsHookBundleSchema.parse({ name: 'empty', version: '1.0.0', hooks: [] })).toThrow();
  });

  it('applies bindings and lockfile defaults', () => {
    const bindings = DotAgentsHookBindingsSchema.parse({ project: {} });
    expect(bindings.schema).toBe(1);
    expect(bindings.project).toEqual({ bundles: [], resolution: 'compose' });
    expect(bindings.agents).toBeUndefined();
    expect(bindings.subprojects).toBeUndefined();

    const lockfile = DotAgentsHookLockfileSchema.parse({ packages: [] });
    expect(lockfile.schema).toBe(1);
    expect(lockfile.packages).toEqual([]);
  });

  it('round-trips bundle.yaml with Omit-on-Default and nested requires', () => {
    const doc = DotAgentsHookBundleSchema.parse({
      name: 'team-hooks',
      version: '2.1.0',
      dialect: 'claude-code',
      capabilities: ['hooks'],
      hooks: [
        { name: 'format', file: 'hooks/format.yaml' },
        { name: 'lint', file: 'hooks/lint.yaml' },
      ],
      files: ['README.md'],
      requires: { secrets: ['GITHUB_TOKEN'] },
      license: 'MIT',
      tags: ['team'],
    });

    const yaml = serializeHookBundleYaml(doc);
    expect(yaml).not.toContain('description:');
    expect(yaml).not.toContain('dialect: dotagents');
    expect(yaml).not.toContain('models:');
    expect(yaml).toContain('schema: 1');

    const parsed = parseHookBundleYaml(yaml);
    expect(parsed.name).toBe('team-hooks');
    expect(parsed.version).toBe('2.1.0');
    expect(parsed.dialect).toBe('claude-code');
    expect(parsed.hooks.map((hook) => hook.name)).toEqual(['format', 'lint']);
    expect(parsed.files).toEqual(['README.md']);
    expect(parsed.requires).toEqual({ secrets: ['GITHUB_TOKEN'], models: [] });
    expect(parsed.license).toBe('MIT');
  });

  it('round-trips bindings.yaml across project, agents, and subprojects scopes', () => {
    const doc = DotAgentsHookBindingsSchema.parse({
      project: { bundles: [{ name: 'core-hooks' }], resolution: 'override' },
      agents: { reviewer: { bundles: [{ name: 'core-hooks', version: '1.0.0' }] } },
      subprojects: { billing: {} },
    });

    const yaml = serializeHookBindingsYaml(doc);
    expect(yaml).not.toContain('resolution: compose');

    const parsed = parseHookBindingsYaml(yaml);
    expect(parsed.project?.resolution).toBe('override');
    expect(parsed.project?.bundles).toEqual([{ name: 'core-hooks' }]);
    expect(parsed.agents?.reviewer.bundles[0]?.version).toBe('1.0.0');
    expect(parsed.subprojects?.billing).toEqual({ bundles: [], resolution: 'compose' });
  });

  it('round-trips hooks.lock.yaml packages', () => {
    const doc = DotAgentsHookLockfileSchema.parse({
      packages: [
        {
          name: 'core-hooks',
          version: '1.0.0',
          digest: DIGEST_A,
          source: 'registry',
          path: 'packages/core-hooks',
          installed_at: '2026-12-01T00:00:00Z',
        },
        { name: 'extra-hooks', version: '0.2.0', digest: DIGEST_B, path: 'packages/extra-hooks' },
      ],
    });

    const yaml = serializeHookLockfileYaml(doc);
    expect(yaml).toContain('schema: 1');
    expect(yaml).toContain(DIGEST_A);

    const parsed = parseHookLockfileYaml(yaml);
    expect(parsed.packages).toHaveLength(2);
    expect(parsed.packages[0]?.digest).toBe(DIGEST_A);
    expect(parsed.packages[0]?.installed_at).toBe('2026-12-01T00:00:00Z');
    expect(parsed.packages[1]?.source).toBeUndefined();
  });

  it('computes a deterministic, order-independent content digest', () => {
    const files = { 'hooks/b.yaml': 'second', 'hooks/a.yaml': 'first' };
    const digest = hookBundleDigest(files);

    expect(digest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(digest).toBe(hookBundleDigest({ 'hooks/a.yaml': 'first', 'hooks/b.yaml': 'second' }));
    expect(digest).toBe(hookBundleDigest(files));
    expect(digest).toBe(`sha256:${createHash('sha256').update('hooks/a.yaml\0first\0hooks/b.yaml\0second\0').digest('hex')}`);

    expect(hookBundleDigest({ 'hooks/a.yaml': 'first', 'hooks/b.yaml': 'changed' })).not.toBe(digest);
    expect(hookBundleDigest({ 'hooks/a.yaml': 'first', 'hooks/c.yaml': 'second' })).not.toBe(digest);
    expect(hookBundleDigest({})).not.toBe(digest);
  });

  it('rejects absolute, escaping, and backslash hook package paths', () => {
    const base = { name: 'pkg', version: '1.0.0' };
    for (const file of ['/etc/hooks/a.yaml', '../a.yaml', 'hooks/../../a.yaml', 'hooks\\a.yaml']) {
      expect(() => DotAgentsHookBundleSchema.parse({ ...base, hooks: [{ name: 'h', file }] })).toThrow();
    }
    expect(() => DotAgentsHookBundleSchema.parse({ ...base, hooks: [{ name: 'h', file: 'hooks/a.yaml' }], files: ['../secret'] })).toThrow();
    expect(isRelativeHookPackagePath('hooks/a.yaml')).toBe(true);
    expect(isRelativeHookPackagePath('./hooks/a.yaml')).toBe(true);
    expect(isRelativeHookPackagePath('hooks/../a.yaml')).toBe(false);
    expect(DotAgentsHookBundleSchema.parse({ ...base, hooks: [{ name: 'h', file: 'hooks/a.yaml' }], files: ['docs/readme.md'] }).files).toEqual([
      'docs/readme.md',
    ]);
  });

  it('rejects duplicate hook names in a bundle', () => {
    expect(() =>
      DotAgentsHookBundleSchema.parse({
        name: 'pkg',
        version: '1.0.0',
        hooks: [
          { name: 'dup', file: 'a.yaml' },
          { name: 'dup', file: 'b.yaml' },
        ],
      }),
    ).toThrow(/Duplicate hook name/);
  });

  it('rejects duplicate (name, version) identities and malformed digests in the lockfile', () => {
    const pkg = { name: 'core-hooks', version: '1.0.0', digest: DIGEST_A, path: 'packages/core-hooks' };
    expect(() => DotAgentsHookLockfileSchema.parse({ packages: [pkg, { ...pkg, path: 'packages/other' }] })).toThrow(/Duplicate lockfile package identity/);
    expect(() => DotAgentsHookLockfileSchema.parse({ packages: [pkg, { ...pkg, version: '2.0.0' }] })).not.toThrow();
    expect(() => DotAgentsHookLockfileSchema.parse({ packages: [{ ...pkg, digest: 'sha256:xyz' }] })).toThrow();
  });
});
