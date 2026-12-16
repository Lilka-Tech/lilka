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
    tests_total: usize,
    tests_skipped: usize,
}

#[derive(Debug, Serialize)]
pub struct RunSummary {
    pub total_batches: usize,
    pub passed: usize,
    pub failed: usize,
    pub skipped: usize,
    pub total_tests: usize,
    pub total_skipped_tests: usize,
    pub duration_ms: u128,
    pub shard_index: u32,
    pub shard_count: u32,
    pub batches: Vec<BatchSummary>,
}

impl RunSummary {
    pub fn from_results(results: &[BatchResult], skipped: usize, shard_index: u32, shard_count: u32) -> Self {
        let passed = results.iter().filter(|result| result.exit_code == 0).count();
        let failed = results.len() - passed;
        let total_tests = results.iter().map(|result| result.tests_total).sum();
        let total_skipped_tests = results.iter().map(|result| result.tests_skipped).sum();
        let duration_ms = results.iter().map(|result| result.duration_ms).sum();

        Self {
            total_batches: results.len(),
            passed,
            failed,
            skipped,
            total_tests,
            total_skipped_tests,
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
                    tests_total: result.tests_total,
                    tests_skipped: result.tests_skipped,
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::manifest::Batch;

    fn sample_batch(id: &str, tier: &str) -> Batch {
        Batch {
            id: id.to_string(),
            shard: None,
            tier: tier.to_string(),
            mode: "file".to_string(),
            paths: vec![],
            concurrency: 1,
            files: vec![],
        }
    }

    #[test]
    fn serializes_backwards_compatible_fields_and_testcase_skip_counts() {
        let results = vec![
            BatchResult {
                batch: sample_batch("pure:a", "pure"),
                exit_code: 0,
                duration_ms: 120,
                output: String::new(),
                attempts: 1,
                cached: false,
                tests_total: 10,
                tests_skipped: 0,
            },
            BatchResult {
                batch: sample_batch("postgres:b", "postgres"),
                exit_code: 0,
                duration_ms: 450,
                output: String::new(),
                attempts: 1,
                cached: false,
                tests_total: 8,
                tests_skipped: 8,
            },
            BatchResult {
                batch: sample_batch("native-history:c", "native-history"),
                exit_code: 1,
                duration_ms: 300,
                output: "boom".to_string(),
                attempts: 2,
                cached: false,
                tests_total: 3,
                tests_skipped: 2,
            },
        ];

        let summary = RunSummary::from_results(&results, 4, 2, 4);
        let value = serde_json::to_value(&summary).expect("serialize RunSummary");

        assert_eq!(value["total_batches"], 3);
        assert_eq!(value["passed"], 2);
        assert_eq!(value["failed"], 1);
        assert_eq!(value["skipped"], 4);
        assert_eq!(value["total_tests"], 21);
        assert_eq!(value["total_skipped_tests"], 10);
        assert_eq!(value["duration_ms"], 870);
        assert_eq!(value["shard_index"], 2);
        assert_eq!(value["shard_count"], 4);

        let batches = value["batches"].as_array().expect("batches array");
        assert_eq!(batches.len(), 3);
        assert_eq!(batches[0]["id"], "pure:a");
        assert_eq!(batches[0]["tier"], "pure");
        assert_eq!(batches[0]["exit_code"], 0);
        assert_eq!(batches[0]["duration_ms"], 120);
        assert_eq!(batches[0]["attempts"], 1);
        assert_eq!(batches[0]["cached"], false);
        assert_eq!(batches[0]["tests_total"], 10);
        assert_eq!(batches[0]["tests_skipped"], 0);

        assert_eq!(batches[1]["tests_total"], 8);
        assert_eq!(batches[1]["tests_skipped"], 8);
        assert_eq!(batches[2]["tests_total"], 3);
        assert_eq!(batches[2]["tests_skipped"], 2);
    }
}
