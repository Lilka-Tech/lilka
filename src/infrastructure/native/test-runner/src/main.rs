mod junit;
mod manifest;
mod runner;
mod shard;
mod summary;

use clap::{Parser, Subcommand};
use manifest::TestManifest;
use runner::{max_workers_from_env, run_batches, start_batch_index_from_env, BatchResult};
use shard::{batch_in_shard, shard_config_from_env};
use std::path::{Path, PathBuf};
use std::process;

#[derive(Debug, Parser)]
#[command(name = "lilka-test-runner", about = "Lilka test batch orchestrator")]
struct Cli {
    #[arg(long, default_value = "test/test-manifest.json")]
    manifest: PathBuf,

    #[arg(long, default_value = ".")]
    repo_root: PathBuf,

    #[command(subcommand)]
    command: Commands,
}

#[derive(Debug, Subcommand)]
enum Commands {
    /// Print batches selected for the current shard.
    Schedule,
    /// Execute manifest batches with a worker pool.
    Run {
        #[arg(long, default_value = "reports/test/junit.xml")]
        junit: PathBuf,

        #[arg(long, default_value = "reports/test/summary.json")]
        summary: PathBuf,
    },
    /// Verify batch file coverage against manifest metadata.
    VerifyCoverage,
}

fn filter_batches(manifest: &TestManifest) -> (Vec<manifest::Batch>, u32, u32, usize) {
    let (shard_index, shard_count) = shard_config_from_env();
    let start_at = start_batch_index_from_env();
    let mut skipped_before_start = 0usize;
    let mut selected = Vec::new();

    for (index, batch) in manifest.batches.iter().enumerate() {
        let batch_number = index + 1;
        if batch_number < start_at {
            skipped_before_start += 1;
            continue;
        }
        if batch.shard.map(|assigned| assigned == shard_index).unwrap_or_else(|| batch_in_shard(&batch.id, shard_index, shard_count)) {
            selected.push(batch.clone());
        }
    }

    (selected, shard_index, shard_count, skipped_before_start)
}

fn load_manifest(path: &Path) -> TestManifest {
    match TestManifest::load(path) {
        Ok(manifest) => manifest,
        Err(error) => {
            eprintln!("{error}");
            process::exit(2);
        }
    }
}

#[tokio::main]
async fn main() {
    let cli = Cli::parse();
    let manifest = load_manifest(&cli.manifest);

    match cli.command {
        Commands::Schedule => {
            let (batches, shard_index, shard_count, skipped) = filter_batches(&manifest);
            let payload = serde_json::json!({
                "shardIndex": shard_index,
                "shardCount": shard_count,
                "skippedBeforeStart": skipped,
                "batches": batches,
            });
            println!("{}", serde_json::to_string_pretty(&payload).expect("serialize schedule"));
        }
        Commands::VerifyCoverage => {
            if let Err(error) = manifest.verify_coverage() {
                eprintln!("test inventory verification failed: {error}");
                process::exit(1);
            }
            println!(
                "test inventory ok: {} files across {} batches",
                manifest.total_files, manifest.total_batches
            );
        }
        Commands::Run { junit, summary } => {
            if let Err(error) = manifest.verify_coverage() {
                eprintln!("test inventory verification failed: {error}");
                process::exit(1);
            }

            let (batches, shard_index, shard_count, skipped_before_start) = filter_batches(&manifest);
            if batches.is_empty() {
                eprintln!("[test-runner] no batches selected for shard {shard_index}/{shard_count}");
            } else {
                eprintln!(
                    "[test-runner] running {} batches (shard {shard_index}/{shard_count}, workers {})",
                    batches.len(),
                    max_workers_from_env()
                );
            }

            let results = match run_batches(batches, &cli.repo_root, max_workers_from_env()).await {
                Ok(results) => results,
                Err(error) => {
                    eprintln!("{error}");
                    process::exit(127);
                }
            };

            if let Err(error) = junit::write_junit(&junit, &results) {
                eprintln!("{error}");
                process::exit(127);
            }
            if let Err(error) = summary::RunSummary::from_results(&results, skipped_before_start, shard_index, shard_count).write(&summary) {
                eprintln!("{error}");
                process::exit(127);
            }

            let failed = results.iter().filter(|result| result.exit_code != 0).count();
            print_run_report(&results, failed);
            if failed > 0 {
                process::exit(1);
            }
        }
    }
}

fn format_run_report(results: &[BatchResult], failed: usize) -> String {
    let passed = results.len() - failed;
    let total_tests: usize = results.iter().map(|result| result.tests_total).sum();
    let total_skipped: usize = results.iter().map(|result| result.tests_skipped).sum();
    let executed_tests = total_tests.saturating_sub(total_skipped);

    let mut lines = vec![
        format!("\n[test-runner] {passed}/{} batches passed.", results.len()),
        format!(
            "[test-runner] testcases: {total_tests} total, {executed_tests} executed, {total_skipped} skipped."
        ),
    ];

    let skipped_batches: Vec<&BatchResult> = results
        .iter()
        .filter(|result| result.tests_skipped > 0)
        .collect();
    if !skipped_batches.is_empty() {
        let fully_skipped_count = skipped_batches
            .iter()
            .filter(|result| result.tests_total > 0 && result.tests_skipped == result.tests_total)
            .count();
        lines.push(format!(
            "[test-runner] WARNING: {total_skipped} skipped testcase(s) across {} batch(es) ({fully_skipped_count} fully skipped):",
            skipped_batches.len()
        ));
        for result in skipped_batches {
            if result.tests_total > 0 && result.tests_skipped == result.tests_total {
                lines.push(format!(
                    "[test-runner] WARNING: 100% SKIPPED {} (tier {}, {}/{} testcases skipped)",
                    result.batch.id, result.batch.tier, result.tests_skipped, result.tests_total
                ));
            } else {
                lines.push(format!(
                    "[test-runner] WARNING: SKIPPED {} (tier {}, {}/{} testcases skipped)",
                    result.batch.id, result.batch.tier, result.tests_skipped, result.tests_total
                ));
            }
        }
    }

    for result in results.iter().filter(|result| result.exit_code != 0) {
        lines.push(format!(
            "[test-runner] FAILED {} (tier {}, exit {}, {} ms, {} attempt(s))",
            result.batch.id, result.batch.tier, result.exit_code, result.duration_ms, result.attempts
        ));
    }

    lines.join("\n")
}

fn print_run_report(results: &[BatchResult], failed: usize) {
    eprintln!("{}", format_run_report(results, failed));
}

#[cfg(test)]
mod tests {
    use super::*;
    use manifest::Batch;

    fn sample_result(
        id: &str,
        tier: &str,
        exit_code: i32,
        tests_total: usize,
        tests_skipped: usize,
    ) -> BatchResult {
        BatchResult {
            batch: Batch {
                id: id.to_string(),
                shard: None,
                tier: tier.to_string(),
                mode: "file".to_string(),
                paths: vec![],
                concurrency: 1,
                files: vec![],
            },
            exit_code,
            duration_ms: 100,
            output: String::new(),
            attempts: 1,
            cached: false,
            tests_total,
            tests_skipped,
        }
    }

    #[test]
    fn report_warns_explicitly_on_partial_and_fully_skipped_batches() {
        let results = vec![
            sample_result("pure:ok", "pure", 0, 12, 0),
            sample_result("native-history:partial", "native-history", 0, 3, 2),
            sample_result("postgres:all-skipped", "postgres", 0, 8, 8),
        ];

        let report = format_run_report(&results, 0);
        assert!(report.contains("[test-runner] 3/3 batches passed."));
        assert!(report.contains("[test-runner] testcases: 23 total, 13 executed, 10 skipped."));
        assert!(report.contains(
            "[test-runner] WARNING: 10 skipped testcase(s) across 2 batch(es) (1 fully skipped):"
        ));
        assert!(report.contains(
            "[test-runner] WARNING: SKIPPED native-history:partial (tier native-history, 2/3 testcases skipped)"
        ));
        assert!(report.contains(
            "[test-runner] WARNING: 100% SKIPPED postgres:all-skipped (tier postgres, 8/8 testcases skipped)"
        ));
    }

    #[test]
    fn report_omits_skip_warnings_when_no_testcases_were_skipped() {
        let results = vec![sample_result("pure:ok", "pure", 0, 5, 0)];
        let report = format_run_report(&results, 0);
        assert!(report.contains("[test-runner] testcases: 5 total, 5 executed, 0 skipped."));
        assert!(!report.contains("WARNING:"));
    }
}
