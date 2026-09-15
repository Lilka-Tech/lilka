export function assertBudget(current, baseline, increase = 0) {
  for (const [key, previous] of Object.entries(baseline)) {
    if (!Number.isFinite(previous) || previous < 0 || !Number.isFinite(current[key]) || current[key] < 0) throw new Error(`Missing or invalid metric: ${key}`);
    if (current[key] > previous * (1 + increase)) throw new Error(`${key}: ${current[key]} exceeds baseline ${previous} + ${increase * 100}%`);
  }
}
export function assertCoverage(current, baseline) {
  for (const [module, metrics] of Object.entries(baseline)) {
    for (const key of ['lines', 'functions']) {
      const value = current[module]?.[key];
      if (!Number.isFinite(metrics[key]) || metrics[key] < 0 || metrics[key] > 1 || !Number.isFinite(value) || value > 1 || value < metrics[key])
        throw new Error(`${module} ${key} coverage regressed or is missing`);
    }
  }
}
export function lcovModules(lcov, roots) {
  const totals = Object.fromEntries(Object.keys(roots).map((key) => [key, { LF: 0, LH: 0, FNF: 0, FNH: 0 }]));
  for (const record of lcov.split('end_of_record')) {
    const file = record.match(/^SF:(.+)$/m)?.[1]?.replaceAll('\\', '/');
    if (!file) continue;
    for (const [module, root] of Object.entries(roots)) {
      if (!file.includes(root)) continue;
      for (const field of ['LF', 'LH', 'FNF', 'FNH']) totals[module][field] += Number(record.match(new RegExp(`^${field}:(\\d+)$`, 'm'))?.[1] ?? 0);
    }
  }
  return Object.fromEntries(Object.entries(totals).map(([module, v]) => [module, { lines: v.LF ? v.LH / v.LF : 0, functions: v.FNF ? v.FNH / v.FNF : 0 }]));
}
