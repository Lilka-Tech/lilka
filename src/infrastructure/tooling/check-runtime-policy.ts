import { readFileSync } from 'node:fs';

interface PackageManifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as PackageManifest;
const dependencyGroups = [manifest.dependencies, manifest.devDependencies, manifest.optionalDependencies, manifest.peerDependencies];
const jestPackages = dependencyGroups
  .flatMap((dependencies) => Object.keys(dependencies ?? {}))
  .filter((name) => name === 'jest' || name.startsWith('jest-') || name.startsWith('@jest/'))
  .sort();

if (jestPackages.length > 0) {
  throw new Error(`Jest is not part of Lilka's runtime policy; use bun:test instead. Found: ${jestPackages.join(', ')}`);
}

console.log('Runtime policy: Bun test runner enforced; no Jest dependencies found.');
