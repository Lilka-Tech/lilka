import type { PairedComparisonSummary, ParetoCellSummary, ThesisCriterionResult, ThesisEvaluation } from './statistics';
import type { ParetoCombinedOutput } from './types';

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function usd(value: number | null): string {
  return value !== null ? `$${value.toFixed(4)}` : 'N/A';
}

function formatWilson(cell: ParetoCellSummary): string {
  return `[${pct(cell.wilson95.lower)}, ${pct(cell.wilson95.upper)}]`;
}

function formatBootstrapCi(comp: PairedComparisonSummary): string {
  const ci = comp.bootstrapCostPerPass.deltaCi95;
  if (!ci) return 'N/A';
  const fmt = (v: number): string => `${v >= 0 ? '+' : '-'}$${Math.abs(v).toFixed(4)}`;
  return `[${fmt(ci[0])}, ${fmt(ci[1])}]`;
}

function renderMatrixSection(evaluation: ThesisEvaluation, repeatsK: number): string[] {
  if (evaluation.cells.length === 0) return ['_No completed runs recorded yet._'];
  const frontierTaskIds = new Set(evaluation.paretoByCostPerTask.frontier.map((point) => point.id));
  const frontierPassIds = new Set(evaluation.paretoByCostPerPass.frontier.map((point) => point.id));

  const lines = [
    `| Tier | Model | Harness | Runs | pass@1 | Wilson 95% CI | pass^${repeatsK} | Local Pass | Inv. Viol. | Mean USD/Task | USD/Pass | Cache Hit | Median ms | Pareto |`,
    '| --- | --- | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  ];

  for (const cell of evaluation.cells) {
    const badges: string[] = [];
    if (frontierTaskIds.has(cell.id)) badges.push('Task');
    if (frontierPassIds.has(cell.id)) badges.push('Pass');
    const paretoBadge = badges.length > 0 ? badges.join('+') : '—';
    const localCell = cell.localPassRate !== null ? pct(cell.localPassRate) : '—';
    lines.push(
      `| ${cell.tier} | \`${cell.model}\` | \`${cell.harness}\` | ${cell.runs} | ${pct(cell.passAt1)} | ${formatWilson(cell)} | ${pct(cell.passPowK)} | ${localCell} | ${pct(cell.invariantViolationRate)} | ${usd(cell.meanCostPerTaskUsd)} | ${usd(cell.usdPerPass)} | ${pct(cell.cacheHitRate)} | ${Math.round(cell.medianDurationMs)} | ${paretoBadge} |`,
    );
  }
  return lines;
}

function renderParetoFrontierTable(evaluation: ThesisEvaluation): string[] {
  const { frontier, dominated } = evaluation.paretoByCostPerPass;
  if (frontier.length === 0) return ['_No Pareto frontier points available._'];
  const cellMap = new Map(evaluation.cells.map((cell) => [cell.id, cell]));

  const lines = [
    'Non-dominated set maximizing `pass@1` and minimizing `USD/Pass` (sorted ascending by cost):',
    '',
    '| Rank | Tier | Model | Harness | pass@1 | Wilson 95% CI | Mean USD/Task | USD/Pass |',
    '| ---: | --- | --- | --- | ---: | --- | ---: | ---: |',
  ];

  frontier.forEach((point, idx) => {
    const cell = cellMap.get(point.id);
    const ci = cell ? formatWilson(cell) : 'N/A';
    lines.push(
      `| ${idx + 1} | ${point.tier} | \`${point.model}\` | \`${point.harness}\` | ${pct(point.passRate)} | ${ci} | ${usd(point.costPerTaskUsd)} | ${usd(point.costPerPassUsd)} |`,
    );
  });

  if (dominated.length > 0) {
    lines.push('', `Dominated configurations (${dominated.length}): ${dominated.map((entry) => `\`${entry.point.tier}/${entry.point.harness}\``).join(', ')}.`);
  }
  return lines;
}

function renderComparisonsTable(comparisons: readonly PairedComparisonSummary[]): string[] {
  if (comparisons.length === 0) {
    return [
      '_Requires at least two tiers (e.g. `workhorse` + `frontier`, or `weak` + `workhorse`) to compute Frontier Gap Closure and Cost Efficiency Ratio._',
    ];
  }
  const lines = [
    '| Comparison | Peer Ref | Harness Uplift Δ | Frontier Gap Closure | Frontier Parity % | Cost Efficiency Ratio | USD/Pass Delta 95% Bootstrap CI |',
    '| --- | --- | ---: | ---: | ---: | ---: | --- |',
  ];
  for (const comp of comparisons) {
    const uplift = `${comp.harnessUpliftDelta >= 0 ? '+' : ''}${(comp.harnessUpliftDelta * 100).toFixed(1)} pp`;
    const gap =
      comp.frontierGapClosure.gapClosurePct !== null
        ? `${comp.frontierGapClosure.gapClosurePct.toFixed(1)}% (${comp.frontierGapClosure.status})`
        : comp.frontierGapClosure.status;
    const parity = comp.frontierParityPct !== null ? `${comp.frontierParityPct.toFixed(1)}%` : 'N/A';
    const efficiency = comp.costEfficiencyRatio !== null ? `${comp.costEfficiencyRatio.toFixed(2)}x` : 'N/A';
    lines.push(`| ${comp.label} | \`${comp.smallBaseHarness}\` | ${uplift} | ${gap} | ${parity} | ${efficiency} | ${formatBootstrapCi(comp)} |`);
  }
  return lines;
}

function renderMermaidParetoChart(cells: readonly ParetoCellSummary[]): string[] {
  if (cells.length === 0) return ['_No data available for chart._'];
  const sorted = [...cells].sort((a, b) => a.meanCostPerTaskUsd - b.meanCostPerTaskUsd || a.passAt1 - b.passAt1);
  const xLabels = sorted.map((cell) => `"${cell.tier}:${cell.harness}"`).join(', ');
  const passValues = sorted.map((cell) => (cell.passAt1 * 100).toFixed(1)).join(', ');
  const maxCostCents = Math.max(10, Math.ceil(Math.max(...sorted.map((cell) => cell.meanCostPerTaskUsd * 100)) * 1.15));
  const costValues = sorted.map((cell) => (cell.meanCostPerTaskUsd * 100).toFixed(2)).join(', ');

  return [
    '```mermaid',
    'xychart-beta',
    '  title "Pareto Matrix — Pass Rate (%) ordered by Mean USD/Task"',
    `  x-axis [${xLabels}]`,
    '  y-axis "Pass Rate (%)" 0 --> 100',
    `  bar [${passValues}]`,
    `  line [${passValues}]`,
    '```',
    '',
    '```mermaid',
    'xychart-beta',
    '  title "Mean Cost per Task (USD cents) by Tier and Harness"',
    `  x-axis [${xLabels}]`,
    `  y-axis "Mean Cost (cents)" 0 --> ${maxCostCents}`,
    `  bar [${costValues}]`,
    '```',
  ];
}

function badgeForStatus(status: ThesisCriterionResult['status']): string {
  if (status === 'passed') return 'PASS';
  if (status === 'partial') return 'PARTIAL';
  if (status === 'failed') return 'FAIL';
  return 'INSUFFICIENT_DATA';
}

function renderThesisVerdictSection(evaluation: ThesisEvaluation): string[] {
  const lines: string[] = [`**Overall Verdict:** \`${evaluation.overallVerdict}\``, '', '| Criterion | Status | Summary |', '| --- | --- | --- |'];

  for (const criterion of evaluation.criteria) {
    lines.push(`| ${criterion.name} | **${badgeForStatus(criterion.status)}** | ${criterion.summary} |`);
  }

  lines.push('');
  for (const criterion of evaluation.criteria) {
    if (criterion.evidence.length === 0) continue;
    lines.push(`### ${criterion.name} Evidence`);
    for (const item of criterion.evidence) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }
  return lines;
}

export function renderParetoThesisReport(combined: ParetoCombinedOutput, evaluation: ThesisEvaluation): string {
  const tierSummary = Object.entries(combined.tiers)
    .map(([tier, model]) => `\`${tier}=${model}\``)
    .join(', ');
  const budgetNote = combined.budget.haltedByBudget ? 'HALTED BY BUDGET GUARD' : 'WITHIN BUDGET';

  const maxTotalLabel = combined.budget.maxUsdTotal > 0 ? `$${combined.budget.maxUsdTotal.toFixed(2)} max total` : 'unlimited';
  const perCellLabel = combined.budget.maxUsdPerCell > 0 ? `$${combined.budget.maxUsdPerCell.toFixed(2)}` : 'unlimited';
  const lines: string[] = [
    '# Lilka Pareto Frontier Thesis Report',
    '',
    `- Generated: ${combined.generatedAt}`,
    `- Suite: \`${combined.suite}\` (repeats \`k=${combined.repeats}\`, total runs: ${combined.runs.length})`,
    `- Active Tiers: ${tierSummary || '_none_'}`,
    `- Budget: $${combined.budget.spentUsd.toFixed(4)} / ${maxTotalLabel} (per-cell cap: ${perCellLabel}) — **${budgetNote}**`,
    '',
    '## Model Tier × Harness Matrix',
    '',
    ...renderMatrixSection(evaluation, combined.repeats),
    '',
    '## Pareto Frontier (Maximize pass@1, Minimize USD/Pass)',
    '',
    ...renderParetoFrontierTable(evaluation),
    '',
    '## Thesis Pairwise Metrics (Uplift, Frontier Gap Closure, Parity & Cost Efficiency)',
    '',
    ...renderComparisonsTable(evaluation.comparisons),
    '',
    '## Pareto Charts',
    '',
    ...renderMermaidParetoChart(evaluation.cells),
    '',
    '## Thesis Verdict',
    '',
    ...renderThesisVerdictSection(evaluation),
  ];

  return `${lines.join('\n').trimEnd()}\n`;
}
