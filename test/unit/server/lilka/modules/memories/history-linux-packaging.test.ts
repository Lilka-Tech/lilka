import { expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import FpmTarget from 'app-builder-lib/out/targets/FpmTarget';
import { validateConfiguration } from 'app-builder-lib/out/util/config/config';
import { DebugLogger } from 'builder-util/out/DebugLogger';
import { parse } from 'yaml';

it('preserves the installed packager baseline and declares X11 accessibility dependencies', async () => {
  const config = parse(readFileSync('src/infrastructure/repo/configs/electron-builder.yml', 'utf8'));
  const defaults = (FpmTarget.prototype as any).getDefaultDepends('deb') as string[];
  expect(defaults.length).toBeGreaterThan(0);
  for (const dependency of [...defaults, 'python3', 'python3-gi', 'gir1.2-atspi-2.0', 'at-spi2-core', 'x11-utils']) {
    expect(config.deb.depends).toContain(dependency);
  }
  expect(new Set(config.deb.depends).size).toBe(config.deb.depends.length);
  expect(config.linux.target).toContain('AppImage');
  expect(config.linux.target).toContain('deb');
  await expect(validateConfiguration(config, new DebugLogger(false))).resolves.toBeUndefined();
});
