/** True only when Git merge/apply reported an actual integration conflict. */
export function isGitMergeConflictFailure(message: string): boolean {
  const normalized = message.toLowerCase();
  if (!normalized.trim()) return false;

  if (
    /workspace files conflict|repository created in active workspace conflicts|uncommitted changes|not checked out|preserved for retry|reconciliation pending|disappeared during|pending feedback|no completed revision|no integration lineage|no repository revisions|no physical workspace|did not produce an integration tree/i.test(
      normalized,
    )
  ) {
    return false;
  }

  return /merge[- ]tree|merge conflict|conflicted hunks|patch.*conflict|cannot merge|automatic merge failed|conflict in|with conflicts\.|apply.*failed.*conflict/i.test(
    normalized,
  );
}
