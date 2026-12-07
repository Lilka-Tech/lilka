import { readFileSync } from 'node:fs';

export function mutationImpact(files) {
  if (
    files === null ||
    files.some(
      (file) =>
        !/^(src\/|test\/|docs\/)/.test(file) || /^src\/infrastructure\/(repo|tooling)\//.test(file) || /^test\/(scripts|stryker|fixtures\/ci)/.test(file),
    )
  )
    return { typescript: true, native: true };
  return {
    typescript: files.some((file) => /knowledge-labs|\/database\//.test(file)),
    native: files.some((file) => file.startsWith('src/infrastructure/native/harness-fs/')),
  };
}

export function mutationTargets(files) {
  const targets = Object.keys(JSON.parse(readFileSync('src/infrastructure/repo/mutation-baseline.json', 'utf8')));
  if (files === null || mutationImpact(files).native) return targets;
  return targets.filter((target) => {
    const area = target.includes('/database/') ? '/database/' : '/knowledge-labs/';
    return files.some((file) => file.includes(area));
  });
}
