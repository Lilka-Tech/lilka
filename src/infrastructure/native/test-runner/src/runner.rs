use crate::manifest::Batch;
use std::path::Path;
use std::process::Stdio;
use std::time::Instant;
use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;

#[derive(Debug, Clone)]
pub struct BatchResult {
    pub batch: Batch,
    pub exit_code: i32,
    pub duration_ms: u128,
    pub output: String,
    pub attempts: u32,
    pub cached: bool,
}

fn bun_crash(output: &str) -> bool {
    output.contains("Bun has crashed") || output.contains("panic(main thread)")
}

fn bounded_runner_path() -> &'static str {
    "test/scripts/run-bounded-command.mjs"
}

fn bun_executable() -> String {
    std::env::var("LILKA_TEST_BUN").unwrap_or_else(|_| "bun".to_string())
}

fn configure_batch_environment(command: &mut Command, tier: &str) {
    // Entity decorators choose database types during module load. Remove only from
    // the child; the runner must retain the connection for later PostgreSQL batches.
    if tier != "postgres" {
        command.env_remove("DATABASE_URL");
    }
}

async fn read_stream(mut reader: impl tokio::io::AsyncRead + Unpin, label: &str, sink: &mut String) -> Result<(), String> {
    let mut buffer = [0u8; 8192];
    loop {
        let read = reader.read(&mut buffer).await.map_err(|error| format!("failed to read {label}: {error}"))?;
        if read == 0 {
            break;
        }
        let chunk = String::from_utf8_lossy(&buffer[..read]);
        print!("{chunk}");
        sink.push_str(&chunk);
    }
    Ok(())
}

async fn run_batch_once(batch: &Batch, repo_root: &Path) -> Result<(i32, String), String> {
    let mut command = Command::new(bun_executable());
    command
        .current_dir(repo_root)
        .arg(bounded_runner_path())
        .arg(bun_executable())
        .arg("--config=src/infrastructure/repo/bunfig.toml")
        .arg("test")
        .arg(format!("--concurrency={}", batch.concurrency))
        .arg(format!("--timeout={}", std::env::var("LILKA_TEST_CASE_TIMEOUT_MS").unwrap_or_else(|_| "30000".into())));

    let report_dir = repo_root.join("reports/test/cases");
    std::fs::create_dir_all(&report_dir).map_err(|error| error.to_string())?;
    let report_name = batch.id.replace(['/', ':', '\\'], "_");
    command.arg("--reporter=junit").arg(format!("--reporter-outfile={}", report_dir.join(format!("{report_name}.xml")).display()));
    if std::env::var("LILKA_TEST_COVERAGE").as_deref() == Ok("true") {
        command.arg("--coverage").arg("--coverage-reporter=lcov")
            .arg(format!("--coverage-dir=reports/test/coverage/{report_name}"));
    }
    for path in &batch.paths {
        command.arg(path);
    }

    configure_batch_environment(&mut command, &batch.tier);
    command.stdout(Stdio::piped()).stderr(Stdio::piped());

    let mut child = command.spawn().map_err(|error| format!("failed to spawn batch {}: {error}", batch.id))?;
    let stdout = child.stdout.take().expect("stdout piped");
    let stderr = child.stderr.take().expect("stderr piped");

    let mut output = String::new();
    let stdout_task = read_stream(stdout, "stdout", &mut output);
    let mut stderr_output = String::new();
    let stderr_task = read_stream(stderr, "stderr", &mut stderr_output);

    tokio::try_join!(stdout_task, stderr_task)?;
    output.push_str(&stderr_output);

    let status = child.wait().await.map_err(|error| format!("failed to wait for batch {}: {error}", batch.id))?;
    Ok((status.code().unwrap_or(1), output))
}

async fn run_batch_with_retry(batch: Batch, repo_root: &Path) -> BatchResult {
    let started = Instant::now();
    let mut attempts = 0;
    let mut last_output = String::new();
    let mut exit_code = 1;

    for attempt in 1..=2 {
        attempts = attempt;
        match run_batch_once(&batch, repo_root).await {
            Ok((code, output)) => {
                last_output = output;
                exit_code = code;
                if code == 0 || !bun_crash(&last_output) || attempt == 2 {
                    break;
                }
                eprintln!("[test-runner] Bun runtime crashed in {}; retrying once.", batch.id);
            }
            Err(error) => {
                last_output = error;
                exit_code = 127;
                break;
            }
        }
    }

    BatchResult {
        batch,
        exit_code,
        duration_ms: started.elapsed().as_millis(),
        output: last_output,
        attempts,
        cached: false,
    }
}

pub async fn run_batches(
    batches: Vec<Batch>,
    repo_root: &Path,
    max_workers: usize,
) -> Result<Vec<BatchResult>, String> {
    let semaphore = std::sync::Arc::new(Semaphore::new(max_workers.max(1)));
    let repo_root = std::sync::Arc::new(repo_root.to_path_buf());
    let mut join_set = JoinSet::new();

    let isolated = std::sync::Arc::new(Semaphore::new(1));
    for batch in batches {
        let permit = semaphore
            .clone()
            .acquire_owned()
            .await
            .map_err(|error| format!("worker pool closed: {error}"))?;
        let root = repo_root.clone();
        let isolation = isolated.clone();

        join_set.spawn(async move {
            let _permit = permit;
            let _isolated = if batch.tier == "e2e" || batch.tier == "native-history" {
                Some(isolation.acquire_owned().await.expect("isolation semaphore open"))
            } else { None };
            run_batch_with_retry(batch, &root).await
        });
    }

    let mut results = Vec::new();
    while let Some(joined) = join_set.join_next().await {
        results.push(joined.map_err(|error| format!("batch task failed: {error}"))?);
    }

    results.sort_by(|left, right| left.batch.id.cmp(&right.batch.id));
    Ok(results)
}

pub fn max_workers_from_env() -> usize {
    std::env::var("LILKA_TEST_MAX_WORKERS")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(4)
}

pub fn start_batch_index_from_env() -> usize {
    std::env::var("LILKA_FULL_SUITE_START")
        .ok()
        .and_then(|value| value.parse().ok())
        .map(|value: usize| value.max(1))
        .unwrap_or(1)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::AsyncWriteExt;

    #[test]
    fn child_environment_probe() {
        let Ok(expected) = std::env::var("LILKA_ENVIRONMENT_PROBE") else { return; };
        assert_eq!(std::env::var("LILKA_PRESERVED_ENV").as_deref(), Ok("preserved"));
        if expected == "postgres" {
            assert_eq!(std::env::var("DATABASE_URL").as_deref(), Ok("postgres://local-fixture"));
        } else {
            assert!(std::env::var_os("DATABASE_URL").is_none());
        }
    }

    #[tokio::test]
    async fn database_url_is_isolated_per_child_without_mutating_parent() {
        let parent_database = std::env::var_os("DATABASE_URL");
        for tier in ["pure", "sqlite", "native-history", "e2e", "unknown", "postgres"] {
            let mut command = Command::new(std::env::current_exe().unwrap());
            command.args(["--exact", "runner::tests::child_environment_probe", "--nocapture"])
                .env("DATABASE_URL", "postgres://local-fixture")
                .env("LILKA_ENVIRONMENT_PROBE", tier)
                .env("LILKA_PRESERVED_ENV", "preserved");
            configure_batch_environment(&mut command, tier);
            let output = command.output().await.unwrap();
            assert!(output.status.success(), "child environment was wrong for tier {tier}");
            assert!(String::from_utf8_lossy(&output.stdout).contains("1 passed"));
            assert_eq!(std::env::var_os("DATABASE_URL"), parent_database);
        }
    }

    #[tokio::test]
    async fn drains_both_pipes_while_a_writer_exceeds_pipe_capacity() {
        let (mut stdout_writer, stdout) = tokio::io::duplex(64);
        let (mut stderr_writer, stderr) = tokio::io::duplex(64);
        let writer = tokio::spawn(async move {
            // stderr fills before stdout closes: sequential reads deadlock here.
            stderr_writer.write_all(&[b'e'; 256]).await.unwrap();
            stdout_writer.write_all(b"done").await.unwrap();
        });
        let mut out = String::new();
        let mut err = String::new();
        tokio::time::timeout(std::time::Duration::from_secs(2), async {
            tokio::try_join!(read_stream(stdout, "stdout", &mut out), read_stream(stderr, "stderr", &mut err)).unwrap();
            writer.await.unwrap();
        }).await.expect("both pipes must be drained concurrently");
        assert_eq!(out, "done");
        assert_eq!(err.len(), 256);
    }
}
