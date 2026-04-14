import { describe, expect, it } from 'bun:test';
import { existsSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

const STEERING_TYPES = ['product', 'structure', 'tech'];

describe('Architecture: steering completeness', () => {
  describe('server modules', () => {
    const serverApps = getDirectories('src/server').filter((d) => d !== 'shared');

    serverApps.forEach((app) => {
      const modules = getDirectories(`src/server/${app}`).filter(
        (d) =>
          !['node_modules', 'dist'].includes(d) &&
          existsSync(`src/server/${app}/${d}/${d}.module.ts`),
      );

      it(`${app} should have an overview in all steering types`, () => {
        STEERING_TYPES.forEach((type) => {
          const path = `docs/${type}/server/${app}/overview.md`;
          expect(existsSync(path)).toBe(true);
        });
      });

      modules.forEach((mod) => {
        it(`${app}/${mod} should have steering in all types`, () => {
          STEERING_TYPES.forEach((type) => {
            const path = `docs/${type}/server/${app}/${mod}/steering.md`;
            expect(existsSync(path)).toBe(true);
          });
        });
      });
    });
  });

  describe('client features', () => {
    const clientApps = getDirectories('src/client').filter((d) => d !== 'shared');

    clientApps.forEach((app) => {
      const featuresDir = `src/client/${app}/features`;
      if (!existsSync(featuresDir)) return;

      const features = getDirectories(featuresDir);

      it(`${app} should have an overview in all steering types`, () => {
        STEERING_TYPES.forEach((type) => {
          const path = `docs/${type}/client/${app}/overview.md`;
          expect(existsSync(path)).toBe(true);
        });
      });

      features.forEach((feature) => {
        it(`${app}/${feature} should have steering in all types`, () => {
          STEERING_TYPES.forEach((type) => {
            const path = `docs/${type}/client/${app}/${feature}/steering.md`;
            expect(existsSync(path)).toBe(true);
          });
        });
      });
    });
  });
});

function getDirectories(path: string): string[] {
  if (!existsSync(path)) return [];
  return readdirSync(path).filter((f) => statSync(join(path, f)).isDirectory());
}
