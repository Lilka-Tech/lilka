import { expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

it('configures Apple Events for the main bundle without expanding helper entitlements', () => {
  const config = readFileSync(resolve('src/infrastructure/repo/configs/electron-builder.yml'), 'utf8');
  const main = readFileSync(resolve('src/assets/packaging/entitlements.mac.plist'), 'utf8');
  const previous = readFileSync(resolve('node_modules/app-builder-lib/templates/entitlements.mac.plist'), 'utf8');
  const keys = (xml: string) => [...xml.matchAll(/<key>([^<]+)<\/key>\s*<true\s*\/>/g)].map((match) => match[1]!).sort();
  expect(keys(main)).toEqual([...keys(previous), 'com.apple.security.automation.apple-events'].sort());
  expect(config).toContain('  entitlements: src/assets/packaging/entitlements.mac.plist');
  expect(config).not.toContain('entitlementsInherit: src/assets/packaging/entitlements.mac.plist');
  expect(config).toContain('NSAppleEventsUsageDescription:');
  expect(config).toContain('hardenedRuntime: true');
});
