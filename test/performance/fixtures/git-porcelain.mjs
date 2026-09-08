// Synthetic `git status` porcelain generators for the parsing microbench.
//
// Produces deterministic porcelain-v1 output at a requested scale so we can
// measure GitStatusPorcelainParser.parse against "large repository" inputs
// without needing a real multi-thousand-file repo checked out. Covers both
// wire formats the parser accepts:
//   * NUL-terminated (`git status --porcelain -z`) — rename emits two records.
//   * line-delimited (`git status --porcelain`) — rename uses ` -> `.
//
// Status codes are drawn from a fixed rotation so output is reproducible.

const STATUS_ROTATION = [
  ' M', // worktree modified
  'M ', // staged modified
  'A ', // added
  ' D', // deleted (worktree)
  '??', // untracked
  'MM', // staged + worktree modified
  'R ', // renamed (staged)
];

function makePath(index) {
  const depth = index % 4;
  const segments = ['packages', `pkg-${index % 12}`, 'src', `feature-${index % 40}`];
  const leaf = `module-${index}.${['ts', 'tsx', 'json', 'css'][index % 4]}`;
  return `${segments.slice(0, 2 + depth).join('/')}/${leaf}`;
}

/**
 * Build NUL-terminated porcelain output with `count` entries.
 * @param {number} count
 * @param {number} [renameEvery] emit a rename (two records) every N entries
 */
export function nullTerminatedPorcelain(count, renameEvery = 15) {
  const parts = [];
  for (let index = 0; index < count; index += 1) {
    const isRename = index % renameEvery === renameEvery - 1;
    const status = isRename ? 'R ' : STATUS_ROTATION[index % STATUS_ROTATION.length];
    const target = makePath(index);
    parts.push(`${status} ${target}`);
    if (isRename) parts.push(makePath(index + 100000)); // rename source is a separate NUL record
  }
  return `${parts.join('\0')}\0`;
}

/**
 * Build line-delimited porcelain output with `count` entries.
 * @param {number} count
 * @param {number} [renameEvery]
 */
export function lineDelimitedPorcelain(count, renameEvery = 15) {
  const lines = [];
  for (let index = 0; index < count; index += 1) {
    const isRename = index % renameEvery === renameEvery - 1;
    if (isRename) {
      lines.push(`R  ${makePath(index + 100000)} -> ${makePath(index)}`);
    } else {
      const status = STATUS_ROTATION[index % STATUS_ROTATION.length];
      lines.push(`${status} ${makePath(index)}`);
    }
  }
  return lines.join('\n');
}

/** Some entries carry paths that require quoting/unquoting (spaces, unicode). */
export function quotedPathsPorcelain(count) {
  const lines = [];
  for (let index = 0; index < count; index += 1) {
    lines.push(`?? "packages/dir with spaces/arquivo-${index}-ção.ts"`);
  }
  return lines.join('\n');
}
