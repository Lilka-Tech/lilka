use crate::runner::BatchResult;
use serde::Serialize;
use std::fs;
use std::path::Path;

#[derive(Debug, Serialize)]
pub(crate) struct BatchSummary {
    id: String,
    tier: String,
    exit_code: i32,
    duration_ms: u128,
    attempts: u32,
    cached: bool,
}

#[derive(Debug, Serialize)]
pub struct RunSummary {
    pub total_batches: usize,
    pub passed: usize,
    pub failed: usize,
    pub skipped: usize,
    pub duration_ms: u128,
    pub shard_index: u32,
    pub shard_count: u32,
    pub batches: Vec<BatchSummary>,
}

impl RunSummary {
    pub fn from_results(results: &[BatchResult], skipped: usize, shard_index: u32, shard_count: u32) -> Self {
        let passed = results.iter().filter(|result| result.exit_code == 0).count();
        let failed = results.len() - passed;
        let duration_ms = results.iter().map(|result| result.duration_ms).sum();

        Self {
            total_batches: results.len(),
            passed,
            failed,
            skipped,
            duration_ms,
            shard_index,
            shard_count,
            batches: results
                .iter()
                .map(|result| BatchSummary {
                    id: result.batch.id.clone(),
                    tier: result.batch.tier.clone(),
                    exit_code: result.exit_code,
                    duration_ms: result.duration_ms,
                    attempts: result.attempts,
                    cached: result.cached,
                })
                .collect(),
        }
    }

    pub fn write(&self, path: &Path) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|error| format!("failed to create {}: {error}", parent.display()))?;
        }
        let json = serde_json::to_string_pretty(self).map_err(|error| format!("failed to serialize summary: {error}"))?;
        fs::write(path, format!("{json}\n")).map_err(|error| format!("failed to write {}: {error}", path.display()))
    }
}
