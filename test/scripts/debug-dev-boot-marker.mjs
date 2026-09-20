/** @param {string} phase */
export function debugDevBootMarker(phase, extra = {}) {
  const payload = {
    sessionId: '853203',
    runId: process.env.LILKA_DEBUG_BOOT_RUN_ID ?? 'pre-fix',
    hypothesisId: 'A',
    location: 'test/scripts/debug-dev-boot-marker.mjs',
    message: `dev-preflight:${phase}`,
    data: { phase, elapsedSinceProcessStartMs: Math.round(performance.now()), ...extra },
    timestamp: Date.now(),
  };
  // #region agent log
  fetch('http://127.0.0.1:7458/ingest/e4441d6a-1523-4df8-be51-b735a8259798', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '853203' },
    body: JSON.stringify(payload),
  }).catch(() => {});
  // #endregion
}

if (import.meta.main) {
  const phase = process.argv[2] ?? 'unknown';
  debugDevBootMarker(phase);
}
