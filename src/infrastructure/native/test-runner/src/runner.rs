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
    pub tests_total: usize,
    pub tests_skipped: usize,
}

struct BatchAttemptOutcome {
    exit_code: i32,
    output: String,
    tests_total: usize,
    tests_skipped: usize,
}

fn parse_xml_test_counts(attrs: &str) -> (Option<usize>, Option<usize>) {
    let bytes = attrs.as_bytes();
    let mut i = 0;
    let mut tests = None;
    let mut skipped = None;

    while i < bytes.len() {
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() || bytes[i] == b'/' || bytes[i] == b'>' {
            break;
        }

        let name_start = i;
        while i < bytes.len()
            && !bytes[i].is_ascii_whitespace()
            && bytes[i] != b'='
            && bytes[i] != b'/'
            && bytes[i] != b'>'
        {
            i += 1;
        }
        let name = &attrs[name_start..i];

        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() || bytes[i] != b'=' {
            if i == name_start {
                i += 1;
            }
            continue;
        }
        i += 1;

        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() || (bytes[i] != b'"' && bytes[i] != b'\'') {
            break;
        }
        let quote = bytes[i];
        i += 1;
        let val_start = i;
        while i < bytes.len() && bytes[i] != quote {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let value = &attrs[val_start..i];
        i += 1;

        match name {
            "tests" => tests = value.trim().parse::<usize>().ok(),
            "skipped" => skipped = value.trim().parse::<usize>().ok(),
            _ => {}
        }
    }

    (tests, skipped)
}

/// Parses aggregate `(tests_total, tests_skipped)` from a Bun JUnit XML report.
///
/// Bun emits a root `<testsuites name="bun test" tests="N" ... skipped="M" ...>`
/// containing nested `<testsuite>` elements (one per file and one per `describe` block).
/// Preferring `<testsuites>` avoids double-counting nested `<testsuite>` tags; if a
/// JUnit file omits aggregate attributes on `<testsuites>`, fall back to summing only
/// top-level `<testsuite>` elements.
pub(crate) fn parse_junit_case_counts(xml: &str) -> (usize, usize) {
    let bytes = xml.as_bytes();
    let mut i = 0;
    let mut root_tests: Option<usize> = None;
    let mut root_skipped: Option<usize> = None;
    let mut testsuite_depth = 0usize;
    let mut top_level_tests = 0usize;
    let mut top_level_skipped = 0usize;

    while i < bytes.len() {
        let Some(rel_lt) = bytes[i..].iter().position(|&b| b == b'<') else {
            break;
        };
        i += rel_lt;

        if xml[i..].starts_with("<!--") {
            let Some(end) = xml[i + 4..].find("-->") else {
                break;
            };
            i += 4 + end + 3;
            continue;
        }
        if xml[i..].starts_with("<![CDATA[") {
            let Some(end) = xml[i + 9..].find("]]>") else {
                break;
            };
            i += 9 + end + 3;
            continue;
        }
        if xml[i..].starts_with("<?") {
            let Some(end) = xml[i + 2..].find("?>") else {
                break;
            };
            i += 2 + end + 2;
            continue;
        }
        if xml[i..].starts_with("<!") {
            let Some(end) = bytes[i + 2..].iter().position(|&b| b == b'>') else {
                break;
            };
            i += 2 + end + 1;
            continue;
        }

        let tag_start = i + 1;
        let mut cursor = tag_start;
        let mut quote: Option<u8> = None;
        while cursor < bytes.len() {
            let b = bytes[cursor];
            if let Some(q) = quote {
                if b == q {
                    quote = None;
                }
            } else if b == b'"' || b == b'\'' {
                quote = Some(b);
            } else if b == b'>' {
                break;
            }
            cursor += 1;
        }
        if cursor >= bytes.len() {
            break;
        }
        let raw_tag = xml[tag_start..cursor].trim();
        i = cursor + 1;

        if let Some(closing) = raw_tag.strip_prefix('/') {
            let tag_name = closing.split_ascii_whitespace().next().unwrap_or("");
            if tag_name == "testsuite" {
                testsuite_depth = testsuite_depth.saturating_sub(1);
            }
            continue;
        }

        let self_closing = raw_tag.ends_with('/');
        let tag_content = if self_closing {
            raw_tag[..raw_tag.len() - 1].trim_end()
        } else {
            raw_tag
        };

        let name_end = tag_content
            .bytes()
            .position(|b| b.is_ascii_whitespace())
            .unwrap_or(tag_content.len());
        let tag_name = &tag_content[..name_end];
        let attrs = &tag_content[name_end..];

        if tag_name == "testsuites" && root_tests.is_none() && root_skipped.is_none() {
            let (tests, skipped) = parse_xml_test_counts(attrs);
            if let (Some(t), Some(s)) = (tests, skipped) {
                return (t, s);
            }
            root_tests = tests;
            root_skipped = skipped;
        } else if tag_name == "testsuite" {
            if testsuite_depth == 0 {
                let (tests, skipped) = parse_xml_test_counts(attrs);
                top_level_tests += tests.unwrap_or(0);
                top_level_skipped += skipped.unwrap_or(0);
            }
            if !self_closing {
                testsuite_depth += 1;
            }
        }
    }

    (
        root_tests.unwrap_or(top_level_tests),
        root_skipped.unwrap_or(top_level_skipped),
    )
}

pub(crate) fn read_junit_case_counts(path: &Path) -> (usize, usize) {
    match std::fs::read_to_string(path) {
        Ok(xml) => parse_junit_case_counts(&xml),
        Err(_) => (0, 0),
    }
}

fn bounded_runner_path() -> &'static str {
    "test/scripts/run-bounded-command.mjs"
}

fn bun_executable() -> String {
    std::env::var("LILKA_TEST_BUN").unwrap_or_else(|_| "bun".to_string())
}

/// SQLite entity metadata is chosen when modules load; keep PostgreSQL batches connected without leaking the URL elsewhere.
fn should_remove_database_url(tier: &str) -> bool {
    tier != "postgres"
}

fn apply_batch_environment(command: &mut Command, tier: &str) {
    if should_remove_database_url(tier) {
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

async fn run_batch_once(batch: &Batch, repo_root: &Path) -> Result<BatchAttemptOutcome, String> {
    let mut command = Command::new(bun_executable());
    command
        .current_dir(repo_root)
        .arg(bounded_runner_path())
        .arg(bun_executable())
        .arg("--config=src/infrastructure/repo/configs/bunfig.toml")
        .arg("test")
        .arg(format!("--concurrency={}", batch.concurrency))
        .arg(format!("--timeout={}", std::env::var("LILKA_TEST_CASE_TIMEOUT_MS").unwrap_or_else(|_| "30000".into())));

    let report_dir = repo_root.join("reports/test/cases");
    std::fs::create_dir_all(&report_dir).map_err(|error| error.to_string())?;
    let report_name = batch.id.replace(['/', ':', '\\'], "_");
    let report_path = report_dir.join(format!("{report_name}.xml"));
    let _ = std::fs::remove_file(&report_path);
    command.arg("--reporter=junit").arg(format!("--reporter-outfile={}", report_path.display()));
    if std::env::var("LILKA_TEST_COVERAGE").as_deref() == Ok("true") {
        command.arg("--coverage").arg("--coverage-reporter=lcov")
            .arg(format!("--coverage-dir=reports/test/coverage/{report_name}"));
    }
    for path in &batch.paths {
        command.arg(path);
    }

    apply_batch_environment(&mut command, &batch.tier);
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
    let (tests_total, tests_skipped) = read_junit_case_counts(&report_path);
    Ok(BatchAttemptOutcome {
        exit_code: status.code().unwrap_or(1),
        output,
        tests_total,
        tests_skipped,
    })
}

async fn run_batch_with_retry(batch: Batch, repo_root: &Path) -> BatchResult {
    let started = Instant::now();
    let mut attempts = 0;
    let mut last_output = String::new();
    let mut exit_code = 1;
    let mut tests_total = 0;
    let mut tests_skipped = 0;

    for attempt in 1..=2 {
        attempts = attempt;
        match run_batch_once(&batch, repo_root).await {
            Ok(outcome) => {
                last_output = outcome.output;
                exit_code = outcome.exit_code;
                tests_total = outcome.tests_total;
                tests_skipped = outcome.tests_skipped;
                if exit_code == 0 || attempt == 2 {
                    break;
                }
                // One retry absorbs load-sensitive flakes; the attempt count is
                // still reported so retried batches stay visible in the summary.
                eprintln!("[test-runner] {} failed (attempt {attempt}); retrying once.", batch.id);
            }
            Err(error) => {
                last_output = error;
                exit_code = 127;
                tests_total = 0;
                tests_skipped = 0;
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
        tests_total,
        tests_skipped,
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
    fn removes_database_url_for_non_postgres_batches_only() {
        for tier in ["pure", "sqlite", "native-history", "e2e", "unknown"] {
            assert!(should_remove_database_url(tier));
        }
        assert!(!should_remove_database_url("postgres"));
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

    #[test]
    fn parses_bun_junit_xml_with_zero_skipped() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="1" assertions="4" failures="0" skipped="0" time="2.05963">
  <testsuite name="test/e2e/lilka/agencies.e2e.test.ts" file="test/e2e/lilka/agencies.e2e.test.ts" tests="1" assertions="4" failures="0" skipped="0" time="1.98867" hostname="host.local">
    <testsuite name="Agencies E2E" file="test/e2e/lilka/agencies.e2e.test.ts" line="29" tests="1" assertions="4" failures="0" skipped="0" time="0.017" hostname="host.local">
      <testcase name="creates, queries, updates, and deletes agency" classname="Agencies E2E" time="0.017039" file="test/e2e/lilka/agencies.e2e.test.ts" line="30" assertions="4" />
    </testsuite>
  </testsuite>
</testsuites>
"#;
        assert_eq!(parse_junit_case_counts(xml), (1, 0));
    }

    #[test]
    fn parses_bun_junit_xml_with_partial_skipped() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="3" assertions="2" failures="0" skipped="2" time="0.483431">
  <testsuite name="test/integration/server/lilka/history-checkpoint-native.integration.test.ts" file="test/integration/server/lilka/history-checkpoint-native.integration.test.ts" tests="3" assertions="2" failures="0" skipped="2" time="0.357684" hostname="host.local">
    <testcase name="reads a clean SQLite image" classname="" time="0" assertions="0">
      <skipped />
    </testcase>
    <testcase name="native checkpoint diagnostics" classname="" time="0.000227" assertions="2" />
    <testcase name="reads verified binary objects" classname="" time="0" assertions="0">
      <skipped />
    </testcase>
  </testsuite>
</testsuites>
"#;
        assert_eq!(parse_junit_case_counts(xml), (3, 2));
    }

    #[test]
    fn parses_bun_junit_xml_with_all_skipped_and_nested_suites() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="8" assertions="0" failures="0" skipped="8" time="0.609233">
  <testsuite name="test/integration/server/cloud/postgres-runner.integration.test.ts" file="test/integration/server/cloud/postgres-runner.integration.test.ts" tests="8" assertions="0" failures="0" skipped="8" time="0.441075" hostname="host.local">
    <testsuite name="PostgreSQL runner coordination" file="test/integration/server/cloud/postgres-runner.integration.test.ts" line="16" tests="8" assertions="0" failures="0" skipped="8" time="0" hostname="host.local">
      <testcase name="(unnamed)" classname="PostgreSQL runner coordination" time="0" assertions="0">
        <skipped />
      </testcase>
    </testsuite>
  </testsuite>
</testsuites>
"#;
        assert_eq!(parse_junit_case_counts(xml), (8, 8));
    }

    #[test]
    fn fallback_sums_only_top_level_testsuites_without_double_counting_nested_suites() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<testsuites>
  <testsuite name="file-a.test.ts" tests="5" skipped="2">
    <testsuite name="nested-describe" tests="5" skipped="2">
      <testcase name="a" />
    </testsuite>
  </testsuite>
  <testsuite name="file-b.test.ts" tests="4" skipped="1" />
</testsuites>
"#;
        assert_eq!(parse_junit_case_counts(xml), (9, 3));
    }

    #[test]
    fn parses_attributes_with_embedded_angle_brackets_and_decoy_names() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<!-- <testsuites tests="999" skipped="999"> -->
<testsuites name="tests=99 skipped=99 > bun" tests="12" failures="0" skipped="4">
</testsuites>
"#;
        assert_eq!(parse_junit_case_counts(xml), (12, 4));
    }

    #[test]
    fn missing_junit_file_returns_zero_counts() {
        let missing = std::env::temp_dir().join(format!(
            "lilka-test-runner-missing-{}.xml",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&missing);
        assert_eq!(read_junit_case_counts(&missing), (0, 0));
    }

    #[test]
    fn reads_junit_case_counts_from_disk() {
        let path = std::env::temp_dir().join(format!(
            "lilka-test-runner-junit-{}.xml",
            std::process::id()
        ));
        std::fs::write(
            &path,
            r#"<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="11" assertions="0" failures="0" skipped="11" time="0.512">
</testsuites>
"#,
        )
        .unwrap();
        assert_eq!(read_junit_case_counts(&path), (11, 11));
        let _ = std::fs::remove_file(&path);
    }
}
