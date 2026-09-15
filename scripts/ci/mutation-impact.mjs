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
