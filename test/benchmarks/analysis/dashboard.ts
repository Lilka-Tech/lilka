import { formatOptionalPct, formatOptionalRatio, pct, signedPp, usd } from './math';
import type { AnalysisSummary, HistorySummary, ModelHarnessMetricsSummary } from './types';

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function serializePayload(payload: unknown): string {
  return JSON.stringify(payload).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026');
}

interface DashboardKpi {
  label: string;
  value: string;
  detail: string;
}

function buildRunCountKpi(summary: AnalysisSummary, history?: HistorySummary): DashboardKpi {
  if (history) {
    return { label: 'Benchmark Snapshots', value: String(history.snapshots.length), detail: `${history.rows.length} harness evaluations tracked` };
  }
  return { label: 'Total Runs', value: String(summary.totalRuns), detail: `repeats k = ${summary.repeatsK}` };
}

function buildBestPassKpi(points: readonly ModelHarnessMetricsSummary[]): DashboardKpi {
  const best = [...points].sort((a, b) => b.passAt1 - a.passAt1 || a.meanCostUsd - b.meanCostUsd)[0];
  return {
    label: 'Best Cumulative pass@1',
    value: best ? pct(best.passAt1) : 'N/A',
    detail: best ? `${best.harness} · ${best.model}` : 'No points',
  };
}

function buildBestLocalKpi(points: readonly ModelHarnessMetricsSummary[]): DashboardKpi {
  const best = [...points].filter((point) => point.taskLocalPassRate !== null).sort((a, b) => (b.taskLocalPassRate ?? 0) - (a.taskLocalPassRate ?? 0))[0];
  return {
    label: 'Best Task-Local Pass %',
    value: best ? formatOptionalPct(best.taskLocalPassRate) : 'N/A',
    detail: best ? `${best.harness} · ${best.model}` : 'Layer 1 / N/A',
  };
}

function buildThesisKpis(summary: AnalysisSummary, pareto: AnalysisSummary['pareto']): DashboardKpi[] {
  const bestUplift = [...pareto.comparisons].sort((a, b) => b.harnessUpliftDelta - a.harnessUpliftDelta)[0];
  const bestCostRatio = [...pareto.comparisons]
    .filter((item) => item.costEfficiencyRatio !== null)
    .sort((a, b) => (b.costEfficiencyRatio ?? 0) - (a.costEfficiencyRatio ?? 0))[0];

  return [
    {
      label: 'Best Harness Uplift Δ',
      value: bestUplift ? signedPp(bestUplift.harnessUpliftDelta) : 'N/A',
      detail: bestUplift ? `${bestUplift.lilkaHarness} vs ${bestUplift.baseHarness}` : 'Needs lilka-meta + peer',
    },
    {
      label: 'Best Cost Efficiency Ratio',
      value: bestCostRatio ? formatOptionalRatio(bestCostRatio.costEfficiencyRatio) : usd(summary.budget.observedTotalUsd),
      detail: bestCostRatio
        ? `Parity: ${formatOptionalPct(bestCostRatio.frontierParity)} · Gap: ${formatOptionalPct(bestCostRatio.frontierGapClosure)}`
        : 'Observed Total USD',
    },
  ];
}

function buildDashboardKpis(summary: AnalysisSummary, history?: HistorySummary): DashboardKpi[] {
  const pareto = history ? history.aggregatedPareto : summary.pareto;
  return [
    buildRunCountKpi(summary, history),
    buildBestPassKpi(pareto.points),
    buildBestLocalKpi(pareto.points),
    {
      label: 'Pareto-Optimal Points',
      value: String(pareto.paretoFrontierByMeanCost.length),
      detail: `of ${pareto.points.length} (model × harness) configs`,
    },
    ...buildThesisKpis(summary, pareto),
  ];
}

function renderKpiCards(kpis: readonly DashboardKpi[]): string {
  return kpis
    .map(
      (kpi) =>
        `<article class="kpi-card"><div class="kpi-label">${escapeHtml(kpi.label)}</div><div class="kpi-value">${escapeHtml(kpi.value)}</div><div class="kpi-detail">${escapeHtml(kpi.detail)}</div></article>`,
    )
    .join('');
}

function renderParetoFallbackSvg(points: readonly ModelHarnessMetricsSummary[]): string {
  if (points.length === 0) {
    return '<svg id="pareto-svg" viewBox="0 0 760 360" role="img" aria-label="Pareto Frontier Scatter Plot"><text x="380" y="180" text-anchor="middle" fill="#94a3b8" font-size="14">No (model, harness) points available</text></svg>';
  }
  const maxCost = Math.max(0.01, ...points.map((point) => point.meanCostUsd)) * 1.12;
  const pad = { l: 64, r: 28, t: 24, b: 48 };
  const w = 760 - pad.l - pad.r;
  const h = 360 - pad.t - pad.b;
  const xOf = (cost: number) => pad.l + (cost / maxCost) * w;
  const yOf = (score: number) => pad.t + (1 - Math.max(0, Math.min(1, score))) * h;

  const frontier = points.filter((point) => point.paretoOptimalByMeanCost).sort((a, b) => a.meanCostUsd - b.meanCostUsd);
  const poly = frontier.map((point) => `${xOf(point.meanCostUsd).toFixed(1)},${yOf(point.passAt1).toFixed(1)}`).join(' ');
  const dots = points
    .map((point) => {
      const cx = xOf(point.meanCostUsd).toFixed(1);
      const cy = yOf(point.passAt1).toFixed(1);
      const fill =
        point.modelTier === 'cheap' ? '#22c55e' : point.modelTier === 'workhorse' ? '#38bdf8' : point.modelTier === 'frontier' ? '#f59e0b' : '#a78bfa';
      return `<circle cx="${cx}" cy="${cy}" r="${point.paretoOptimalByMeanCost ? 7 : 5}" fill="${fill}" stroke="${point.paretoOptimalByMeanCost ? '#f8fafc' : '#0f172a'}" stroke-width="1.5"><title>${escapeHtml(`${point.model} / ${point.harness}: ${pct(point.passAt1)} @ ${usd(point.meanCostUsd)}`)}</title></circle>`;
    })
    .join('');

  return `<svg id="pareto-svg" viewBox="0 0 760 360" role="img" aria-label="Pareto Frontier Scatter Plot"><rect x="${pad.l}" y="${pad.t}" width="${w}" height="${h}" fill="#0b1220" stroke="#1e293b"/>${frontier.length >= 2 ? `<polyline points="${poly}" fill="none" stroke="#f8fafc" stroke-width="2" stroke-dasharray="6 4"/>` : ''}${dots}</svg>`;
}

const DASHBOARD_STYLES = `
:root { --bg:#090d16; --panel:#111827; --panel-2:#0f172a; --border:#1f2937; --text:#e5e7eb; --muted:#94a3b8; --accent:#38bdf8; --cheap:#22c55e; --workhorse:#38bdf8; --frontier:#f59e0b; --unknown:#a78bfa; }
* { box-sizing:border-box; }
body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,sans-serif; background:var(--bg); color:var(--text); line-height:1.45; }
.wrap { max-width:1360px; margin:0 auto; padding:24px; }
header { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:flex-end; gap:12px; border-bottom:1px solid var(--border); padding-bottom:16px; margin-bottom:20px; }
h1 { margin:0; font-size:22px; font-weight:700; letter-spacing:-0.02em; }
.subtitle { color:var(--muted); font-size:13px; margin-top:4px; }
.kpi-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:12px; margin-bottom:20px; }
.kpi-card { background:var(--panel); border:1px solid var(--border); border-radius:10px; padding:14px 16px; }
.kpi-label { color:var(--muted); font-size:12px; text-transform:uppercase; letter-spacing:0.04em; }
.kpi-value { font-size:24px; font-weight:700; margin:6px 0 4px; color:#f8fafc; }
.kpi-detail { color:var(--muted); font-size:12px; }
.chart-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(520px,1fr)); gap:16px; margin-bottom:20px; }
.panel { background:var(--panel); border:1px solid var(--border); border-radius:12px; padding:16px; }
.panel-head { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px; margin-bottom:12px; }
.panel-title { font-size:15px; font-weight:600; margin:0; }
.controls { display:flex; flex-wrap:wrap; gap:8px; align-items:center; font-size:12px; }
select, input[type="search"] { background:var(--panel-2); color:var(--text); border:1px solid var(--border); border-radius:6px; padding:6px 10px; font-size:12px; }
label.toggle { display:inline-flex; align-items:center; gap:5px; color:var(--muted); cursor:pointer; }
.svg-wrap { position:relative; width:100%; }
svg { width:100%; height:auto; display:block; }
.legend { display:flex; flex-wrap:wrap; gap:10px; margin-top:10px; font-size:12px; color:var(--muted); }
.legend-item { display:inline-flex; align-items:center; gap:6px; cursor:pointer; padding:2px 8px; border-radius:999px; background:var(--panel-2); border:1px solid var(--border); }
.legend-item.muted { opacity:0.35; }
.swatch { width:10px; height:10px; border-radius:999px; display:inline-block; }
.table-wrap { overflow-x:auto; }
table { width:100%; border-collapse:collapse; font-size:12.5px; }
th, td { text-align:left; padding:9px 10px; border-bottom:1px solid var(--border); white-space:nowrap; }
th { color:var(--muted); font-weight:600; cursor:pointer; user-select:none; }
th:hover { color:#f8fafc; }
td.num, th.num { text-align:right; font-variant-numeric:tabular-nums; }
tr:hover td { background:rgba(56,189,248,0.06); }
.badge { display:inline-block; padding:2px 7px; border-radius:999px; font-size:11px; font-weight:600; }
.tier-cheap { background:rgba(34,197,94,0.16); color:#4ade80; }
.tier-workhorse { background:rgba(56,189,248,0.16); color:#7dd3fc; }
.tier-frontier { background:rgba(245,158,11,0.18); color:#fcd34d; }
.tier-unknown { background:rgba(167,139,250,0.16); color:#c4b5fd; }
.pareto-yes { background:rgba(248,250,252,0.14); color:#f8fafc; }
.tooltip { position:fixed; pointer-events:none; background:#020617; color:#f8fafc; border:1px solid #334155; border-radius:8px; padding:10px 12px; font-size:12px; box-shadow:0 12px 30px rgba(0,0,0,0.5); z-index:99; display:none; max-width:300px; }
@media (max-width:640px) { .chart-grid { grid-template-columns:1fr; } }
`;

const DASHBOARD_SCRIPT = `
(function(){
  const DATA = JSON.parse(document.getElementById('dashboard-data').textContent);
  const TIER_COLORS = { cheap:'#22c55e', workhorse:'#38bdf8', frontier:'#f59e0b', unknown:'#a78bfa' };
  const SERIES_COLORS = ['#38bdf8','#22c55e','#f59e0b','#f472b6','#a78bfa','#fb7185','#2dd4bf','#eab308'];
  const tip = document.getElementById('tooltip');

  function esc(v){ return String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function fmtPct(v){ return v === null || v === undefined ? 'N/A' : (v * 100).toFixed(1) + '%'; }
  function fmtUsd(v){ return v === null || v === undefined ? 'N/A' : '$' + Number(v).toFixed(4); }
  function fmtMs(v){ return v === null || v === undefined ? 'N/A' : Math.round(v).toLocaleString() + ' ms'; }

  function showTip(evt, html){
    tip.innerHTML = html;
    tip.style.display = 'block';
    const x = Math.min(window.innerWidth - 315, evt.clientX + 14);
    const y = Math.min(window.innerHeight - 160, evt.clientY + 14);
    tip.style.left = Math.max(8, x) + 'px';
    tip.style.top = Math.max(8, y) + 'px';
  }
  function hideTip(){ tip.style.display = 'none'; }

  function renderPareto(){
    const mode = document.getElementById('pareto-axis').value;
    const svg = document.getElementById('pareto-svg');
    const allPts = DATA.pareto.points || [];
    const pts = mode === 'usdPerPass' ? allPts.filter(p => p.usdPerPass !== null) : allPts;
    if (!pts.length){
      svg.innerHTML = '<text x="380" y="180" text-anchor="middle" fill="#94a3b8" font-size="14">No points available for selected cost metric</text>';
      return;
    }
    const costOf = p => mode === 'usdPerPass' ? p.usdPerPass : p.meanCostUsd;
    const isOpt = p => mode === 'usdPerPass' ? p.paretoOptimalByUsdPerPass : p.paretoOptimalByMeanCost;
    const maxCost = Math.max(0.005, ...pts.map(costOf)) * 1.15;
    const pad = { l:66, r:26, t:22, b:48 }, W = 760 - pad.l - pad.r, H = 360 - pad.t - pad.b;
    const xOf = c => pad.l + (c / maxCost) * W;
    const yOf = s => pad.t + (1 - Math.max(0, Math.min(1, s))) * H;

    let html = '<rect x="'+pad.l+'" y="'+pad.t+'" width="'+W+'" height="'+H+'" fill="#0b1220" stroke="#1e293b"/>';
    for (let i=0;i<=4;i++){
      const yVal = i * 0.25, y = yOf(yVal);
      html += '<line x1="'+pad.l+'" y1="'+y+'" x2="'+(pad.l+W)+'" y2="'+y+'" stroke="#1e293b" stroke-dasharray="3 3"/>';
      html += '<text x="'+(pad.l-10)+'" y="'+(y+4)+'" text-anchor="end" fill="#94a3b8" font-size="11">'+Math.round(yVal*100)+'%</text>';
      const xVal = (maxCost * i) / 4, x = xOf(xVal);
      html += '<line x1="'+x+'" y1="'+pad.t+'" x2="'+x+'" y2="'+(pad.t+H)+'" stroke="#1e293b" stroke-dasharray="3 3"/>';
      html += '<text x="'+x+'" y="'+(pad.t+H+18)+'" text-anchor="middle" fill="#94a3b8" font-size="11">$'+xVal.toFixed(3)+'</text>';
    }
    html += '<text x="'+(pad.l+W/2)+'" y="352" text-anchor="middle" fill="#cbd5e1" font-size="12">'+(mode==='usdPerPass'?'USD per Pass (lower is better)':'Mean USD per Task (lower is better)')+'</text>';
    html += '<text x="16" y="'+(pad.t+H/2)+'" transform="rotate(-90 16 '+(pad.t+H/2)+')" text-anchor="middle" fill="#cbd5e1" font-size="12">pass@1 (%)</text>';

    const frontier = pts.filter(isOpt).sort((a,b) => costOf(a) - costOf(b));
    if (frontier.length >= 2){
      const poly = frontier.map(p => xOf(costOf(p)).toFixed(1)+','+yOf(p.passAt1).toFixed(1)).join(' ');
      html += '<polyline points="'+poly+'" fill="none" stroke="#f8fafc" stroke-width="2" stroke-dasharray="6 4"/>';
    }
    pts.forEach((p, idx) => {
      const cx = xOf(costOf(p)).toFixed(1), cy = yOf(p.passAt1).toFixed(1);
      const fill = TIER_COLORS[p.modelTier] || TIER_COLORS.unknown;
      const opt = isOpt(p);
      if (opt) html += '<circle cx="'+cx+'" cy="'+cy+'" r="11" fill="none" stroke="#f8fafc" stroke-opacity="0.35" stroke-width="1.5"/>';
      html += '<circle data-pt="'+idx+'" cx="'+cx+'" cy="'+cy+'" r="'+(opt?7:5.5)+'" fill="'+fill+'" stroke="'+(opt?'#f8fafc':'#0f172a')+'" stroke-width="1.5" style="cursor:pointer"/>';
      html += '<text x="'+(Number(cx)+9)+'" y="'+(Number(cy)+3)+'" fill="#cbd5e1" font-size="10">'+esc(p.harness)+'</text>';
    });
    svg.innerHTML = html;
    svg.querySelectorAll('circle[data-pt]').forEach(el => {
      const p = pts[Number(el.getAttribute('data-pt'))];
      el.addEventListener('mousemove', e => showTip(e,
        '<strong>'+esc(p.harness)+'</strong> ('+esc(p.modelTier)+')<br/>'+
        '<span style="color:#94a3b8">'+esc(p.model)+'</span><br/>'+
        'pass@1: <b>'+fmtPct(p.passAt1)+'</b> | Local: <b>'+fmtPct(p.taskLocalPassRate)+'</b><br/>'+
        'Mean USD: <b>'+fmtUsd(p.meanCostUsd)+'</b> | $/Pass: <b>'+fmtUsd(p.usdPerPass)+'</b><br/>'+
        'Inv. Viol: '+fmtPct(p.invariantViolationRate)+' | Tool Err: '+fmtPct(p.toolErrorRate)+'<br/>'+
        'Rework Eff: '+fmtPct(p.reworkEfficacyRate)+' | Reuse: '+fmtPct(p.crossTaskReuseRate)
      ));
      el.addEventListener('mouseleave', hideTip);
    });
  }

  const hiddenSeries = new Set();
  function renderTrend(){
    const metric = document.getElementById('trend-metric').value;
    const svg = document.getElementById('trend-svg');
    const legendEl = document.getElementById('trend-legend');
    const isHistory = Array.isArray(DATA.historySnapshots) && DATA.historySnapshots.length > 0;
    const xLabels = isHistory
      ? DATA.historySnapshots.map(s => s.runId)
      : Array.from(new Set((DATA.amortizationCurves || []).flatMap(c => c.points.map(p => 't='+p.taskIndex))));
    const seriesMap = new Map();
    if (isHistory){
      (DATA.historyRows || []).forEach(r => {
        if (!seriesMap.has(r.harness)) seriesMap.set(r.harness, new Map());
        seriesMap.get(r.harness).set(r.runId, r);
      });
    } else {
      (DATA.amortizationCurves || []).forEach(c => {
        const m = new Map();
        c.points.forEach(p => m.set('t='+p.taskIndex, { passAt1:p.passRate, taskLocalPassRate:p.taskLocalPassRate, meanCostUsd:p.meanCostUsd, medianDurationMs:p.meanDurationMs, invariantViolationRate:null, toolErrorRate:null }));
        seriesMap.set(c.harness, m);
      });
    }
    const names = Array.from(seriesMap.keys()).sort();
    if (!xLabels.length || !names.length){
      svg.innerHTML = '<text x="380" y="180" text-anchor="middle" fill="#94a3b8" font-size="14">No multi-point trend data recorded</text>';
      legendEl.innerHTML = '';
      return;
    }
    const isPct = metric === 'passAt1' || metric === 'taskLocalPassRate' || metric === 'invariantViolationRate' || metric === 'toolErrorRate';
    const rawVals = [];
    names.forEach(name => {
      if (hiddenSeries.has(name)) return;
      xLabels.forEach(lbl => {
        const row = seriesMap.get(name).get(lbl);
        if (row && typeof row[metric] === 'number') rawVals.push(row[metric]);
      });
    });
    const maxY = isPct ? 1 : Math.max(0.001, ...rawVals) * 1.15;
    const pad = { l:66, r:26, t:22, b:48 }, W = 760 - pad.l - pad.r, H = 360 - pad.t - pad.b;
    const xOf = idx => xLabels.length === 1 ? pad.l + W/2 : pad.l + (idx / (xLabels.length - 1)) * W;
    const yOf = val => pad.t + (1 - Math.max(0, Math.min(maxY, val)) / maxY) * H;

    let html = '<rect x="'+pad.l+'" y="'+pad.t+'" width="'+W+'" height="'+H+'" fill="#0b1220" stroke="#1e293b"/>';
    for (let i=0;i<=4;i++){
      const v = (maxY * i) / 4, y = yOf(v);
      const lbl = isPct ? Math.round(v*100)+'%' : metric === 'meanCostUsd' ? '$'+v.toFixed(3) : Math.round(v);
      html += '<line x1="'+pad.l+'" y1="'+y+'" x2="'+(pad.l+W)+'" y2="'+y+'" stroke="#1e293b" stroke-dasharray="3 3"/>';
      html += '<text x="'+(pad.l-10)+'" y="'+(y+4)+'" text-anchor="end" fill="#94a3b8" font-size="11">'+lbl+'</text>';
    }
    xLabels.forEach((lbl, idx) => {
      const x = xOf(idx);
      html += '<text x="'+x+'" y="'+(pad.t+H+20)+'" text-anchor="middle" fill="#94a3b8" font-size="11">'+esc(lbl)+'</text>';
    });

    const dotMeta = [];
    names.forEach((name, sIdx) => {
      if (hiddenSeries.has(name)) return;
      const color = SERIES_COLORS[sIdx % SERIES_COLORS.length];
      const coords = [];
      xLabels.forEach((lbl, idx) => {
        const row = seriesMap.get(name).get(lbl);
        if (!row || typeof row[metric] !== 'number') return;
        const x = xOf(idx), y = yOf(row[metric]);
        coords.push(x.toFixed(1)+','+y.toFixed(1));
        dotMeta.push({ name, lbl, val:row[metric], x, y, color });
      });
      if (coords.length >= 2) html += '<polyline points="'+coords.join(' ')+'" fill="none" stroke="'+color+'" stroke-width="2.2"/>';
    });
    dotMeta.forEach((d, i) => {
      html += '<circle data-td="'+i+'" cx="'+d.x.toFixed(1)+'" cy="'+d.y.toFixed(1)+'" r="5" fill="'+d.color+'" stroke="#0f172a" stroke-width="1.5" style="cursor:pointer"/>';
    });
    svg.innerHTML = html;
    svg.querySelectorAll('circle[data-td]').forEach(el => {
      const d = dotMeta[Number(el.getAttribute('data-td'))];
      const formatted = isPct ? fmtPct(d.val) : metric === 'meanCostUsd' ? fmtUsd(d.val) : fmtMs(d.val);
      el.addEventListener('mousemove', e => showTip(e, '<strong>'+esc(d.name)+'</strong> · '+esc(d.lbl)+'<br/>'+esc(metric)+': <b>'+formatted+'</b>'));
      el.addEventListener('mouseleave', hideTip);
    });

    legendEl.innerHTML = names.map((name, idx) => {
      const color = SERIES_COLORS[idx % SERIES_COLORS.length];
      const muted = hiddenSeries.has(name) ? ' muted' : '';
      return '<span class="legend-item'+muted+'" data-series="'+esc(name)+'"><span class="swatch" style="background:'+color+'"></span>'+esc(name)+'</span>';
    }).join('');
    legendEl.querySelectorAll('[data-series]').forEach(el => {
      el.addEventListener('click', () => {
        const key = el.getAttribute('data-series');
        if (hiddenSeries.has(key)) hiddenSeries.delete(key); else hiddenSeries.add(key);
        renderTrend();
      });
    });
  }

  let sortKey = 'passAt1', sortAsc = false;
  function renderTable(){
    const q = document.getElementById('filter-search').value.trim().toLowerCase();
    const tier = document.getElementById('filter-tier').value;
    const onlyPareto = document.getElementById('filter-pareto').checked;
    const rows = (DATA.pareto.points || []).filter(p => {
      if (tier && p.modelTier !== tier) return false;
      if (onlyPareto && !p.paretoOptimalByMeanCost && !p.paretoOptimalByUsdPerPass) return false;
      if (q && !(p.model+' '+p.harness+' '+p.modelTier).toLowerCase().includes(q)) return false;
      return true;
    }).sort((a,b) => {
      const av = a[sortKey] ?? -1, bv = b[sortKey] ?? -1;
      if (typeof av === 'string' && typeof bv === 'string') return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
      return sortAsc ? Number(av) - Number(bv) : Number(bv) - Number(av);
    });
    const tbody = document.getElementById('matrix-tbody');
    tbody.innerHTML = rows.map(p => '<tr>'+
      '<td>'+esc(p.model)+'</td>'+
      '<td><span class="badge tier-'+esc(p.modelTier)+'">'+esc(p.modelTier)+'</span></td>'+
      '<td><strong>'+esc(p.harness)+'</strong></td>'+
      '<td class="num">'+p.runs+'</td>'+
      '<td class="num">'+fmtPct(p.passAt1)+'</td>'+
      '<td class="num">'+fmtPct(p.taskLocalPassRate)+'</td>'+
      '<td class="num">'+fmtPct(p.invariantViolationRate)+'</td>'+
      '<td class="num">'+fmtPct(p.toolErrorRate)+'</td>'+
      '<td class="num">'+fmtPct(p.reworkEfficacyRate)+'</td>'+
      '<td class="num">'+fmtPct(p.crossTaskReuseRate)+'</td>'+
      '<td class="num">'+fmtUsd(p.meanCostUsd)+'</td>'+
      '<td class="num">'+fmtUsd(p.usdPerPass)+'</td>'+
      '<td class="num">'+fmtMs(p.medianDurationMs)+'</td>'+
      '<td>'+(p.paretoOptimalByMeanCost||p.paretoOptimalByUsdPerPass?'<span class="badge pareto-yes">Pareto</span>':'-')+'</td>'+
      '</tr>').join('') || '<tr><td colspan="14" style="text-align:center;color:#94a3b8">No matching configurations</td></tr>';
  }

  document.getElementById('pareto-axis').addEventListener('change', renderPareto);
  document.getElementById('trend-metric').addEventListener('change', renderTrend);
  document.getElementById('filter-search').addEventListener('input', renderTable);
  document.getElementById('filter-tier').addEventListener('change', renderTable);
  document.getElementById('filter-pareto').addEventListener('change', renderTable);
  document.querySelectorAll('#matrix-table th[data-sort]').forEach(th => {
    th.addEventListener('click', () => {
      const key = th.getAttribute('data-sort');
      if (sortKey === key) sortAsc = !sortAsc; else { sortKey = key; sortAsc = false; }
      renderTable();
    });
  });

  renderPareto();
  renderTrend();
  renderTable();
})();
`;

function renderComparisonsPanel(summary: AnalysisSummary, history?: HistorySummary): string {
  const comparisons = (history ? history.aggregatedPareto : summary.pareto).comparisons;
  if (comparisons.length === 0) return '';
  const rows = comparisons
    .map(
      (item) =>
        `<tr><td>${escapeHtml(item.smallModel)} <span class="badge tier-${escapeHtml(item.smallModelTier)}">${escapeHtml(item.smallModelTier)}</span></td><td>${escapeHtml(item.lilkaHarness)} (${pct(item.lilkaPassAt1)})</td><td>${escapeHtml(item.baseHarness)} (${pct(item.basePassAt1)})</td><td class="num">${signedPp(item.harnessUpliftDelta)}</td><td>${escapeHtml(item.frontierModel && item.frontierHarness ? `${item.frontierModel} / ${item.frontierHarness}` : 'N/A')}</td><td class="num">${formatOptionalPct(item.frontierGapClosure)}</td><td class="num">${formatOptionalPct(item.frontierParity)}</td><td class="num">${formatOptionalRatio(item.costEfficiencyRatio)}</td></tr>`,
    )
    .join('');

  return `<section class="panel" style="margin-bottom:20px"><div class="panel-head"><h2 class="panel-title">Pareto Thesis — Harness Uplift, Frontier Gap Closure &amp; Parity</h2></div><div class="table-wrap"><table><thead><tr><th>Small Model</th><th>Lilka Harness</th><th>Peer Ref</th><th class="num">Harness Uplift Δ</th><th>Frontier Anchor</th><th class="num">Frontier Gap Closure</th><th class="num">Frontier Parity %</th><th class="num">Cost Efficiency</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

export function renderDashboardHtml(params: { title?: string; summary: AnalysisSummary; history?: HistorySummary }): string {
  const { summary, history } = params;
  const title = params.title ?? (history ? 'Lilka Longitudinal & Pareto Benchmark Dashboard' : 'Lilka Harness Pareto Benchmark Dashboard');
  const pareto = history ? history.aggregatedPareto : summary.pareto;
  const kpis = buildDashboardKpis(summary, history);
  const trendHeading = history ? 'Longitudinal Evolution Across Runs' : 'Layer 2 Amortization Trend (t = 1..N)';

  const clientPayload = {
    pareto,
    amortizationCurves: summary.amortizationCurves,
    historySnapshots: history?.snapshots.map((snap) => ({ runId: snap.runId, timestamp: snap.timestamp, totalRuns: snap.totalRuns })) ?? [],
    historyRows: history?.rows ?? [],
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${escapeHtml(title)}</title>
<style>${DASHBOARD_STYLES}</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>${escapeHtml(title)}</h1>
      <div class="subtitle">Generated ${escapeHtml(history?.generatedAt ?? summary.generatedAt)} · Zero-CDN self-contained telemetry report</div>
    </div>
  </header>

  <section class="kpi-grid">${renderKpiCards(kpis)}</section>

  <section class="chart-grid">
    <div class="panel">
      <div class="panel-head">
        <h2 class="panel-title">Pareto Frontier (Model × Harness)</h2>
        <div class="controls">
          <select id="pareto-axis" aria-label="Pareto X-axis metric">
            <option value="meanCostUsd">X: Mean USD / Task</option>
            <option value="usdPerPass">X: USD / Pass</option>
          </select>
        </div>
      </div>
      <div class="svg-wrap">${renderParetoFallbackSvg(pareto.points)}</div>
      <div class="legend">
        <span class="legend-item"><span class="swatch" style="background:#22c55e"></span>cheap</span>
        <span class="legend-item"><span class="swatch" style="background:#38bdf8"></span>workhorse</span>
        <span class="legend-item"><span class="swatch" style="background:#f59e0b"></span>frontier</span>
        <span class="legend-item"><span class="swatch" style="background:#a78bfa"></span>unknown</span>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h2 class="panel-title">${escapeHtml(trendHeading)}</h2>
        <div class="controls">
          <select id="trend-metric" aria-label="Trend Y-axis metric">
            <option value="passAt1">pass@1 (%)</option>
            <option value="taskLocalPassRate">Task-Local Pass (%)</option>
            <option value="invariantViolationRate">Invariant Viol. (%)</option>
            <option value="toolErrorRate">Tool Error (%)</option>
            <option value="meanCostUsd">Mean USD</option>
            <option value="medianDurationMs">Median Duration (ms)</option>
          </select>
        </div>
      </div>
      <div class="svg-wrap"><svg id="trend-svg" viewBox="0 0 760 360" role="img" aria-label="Trend Line Chart"></svg></div>
      <div id="trend-legend" class="legend"></div>
    </div>
  </section>

  ${renderComparisonsPanel(summary, history)}

  <section class="panel">
    <div class="panel-head">
      <h2 class="panel-title">Model × Harness Leaderboard</h2>
      <div class="controls">
        <input id="filter-search" type="search" placeholder="Filter model or harness..."/>
        <select id="filter-tier" aria-label="Filter by model tier">
          <option value="">All tiers</option>
          <option value="cheap">cheap</option>
          <option value="workhorse">workhorse</option>
          <option value="frontier">frontier</option>
          <option value="unknown">unknown</option>
        </select>
        <label class="toggle"><input id="filter-pareto" type="checkbox"/> Pareto optimal only</label>
      </div>
    </div>
    <div class="table-wrap">
      <table id="matrix-table">
        <thead>
          <tr>
            <th data-sort="model">Model</th>
            <th data-sort="modelTier">Tier</th>
            <th data-sort="harness">Harness</th>
            <th class="num" data-sort="runs">Runs</th>
            <th class="num" data-sort="passAt1">pass@1</th>
            <th class="num" data-sort="taskLocalPassRate">Task-Local</th>
            <th class="num" data-sort="invariantViolationRate">Inv. Viol.</th>
            <th class="num" data-sort="toolErrorRate">Tool Err</th>
            <th class="num" data-sort="reworkEfficacyRate">Rework Eff.</th>
            <th class="num" data-sort="crossTaskReuseRate">Reuse %</th>
            <th class="num" data-sort="meanCostUsd">Mean USD</th>
            <th class="num" data-sort="usdPerPass">USD / Pass</th>
            <th class="num" data-sort="medianDurationMs">Median ms</th>
            <th>Pareto</th>
          </tr>
        </thead>
        <tbody id="matrix-tbody"></tbody>
      </table>
    </div>
  </section>
</div>
<div id="tooltip" class="tooltip"></div>
<script id="dashboard-data" type="application/json">${serializePayload(clientPayload)}</script>
<script>${DASHBOARD_SCRIPT}</script>
</body>
</html>
`;
}
