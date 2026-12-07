/** Deterministic longest-first scheduling; unseen batches use the observed median. */
export function assignShards(batches, durations, count) {
  if (!Number.isInteger(count) || count < 1) throw new Error('Invalid shard count');
  const observed = Object.values(durations)
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  const fallback = observed[Math.floor(observed.length / 2)] ?? 1000;
  const weight = (b) => (Number.isFinite(durations[b.id]) && durations[b.id] > 0 ? durations[b.id] : fallback);
  const totals = Array(count).fill(0);
  const assignments = new Map();
  for (const batch of [...batches].sort((a, b) => weight(b) - weight(a) || a.id.localeCompare(b.id))) {
    const index = totals.indexOf(Math.min(...totals));
    assignments.set(batch.id, index + 1);
    totals[index] += weight(batch);
  }
  return batches.map((batch) => ({ ...batch, shard: assignments.get(batch.id) }));
}
