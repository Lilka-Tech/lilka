use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Batch {
    pub id: String,
    #[serde(default)]
    pub shard: Option<u32>,
    pub tier: String,
    pub mode: String,
    pub paths: Vec<String>,
    pub concurrency: u32,
    pub files: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestManifest {
    pub generated_at: String,
    pub total_files: usize,
    pub total_batches: usize,
    pub batches: Vec<Batch>,
}

impl TestManifest {
    pub fn load(path: &Path) -> Result<Self, String> {
        let raw = fs::read_to_string(path).map_err(|error| format!("failed to read {}: {error}", path.display()))?;
        serde_json::from_str(&raw).map_err(|error| format!("failed to parse {}: {error}", path.display()))
    }

    pub fn all_batch_files(&self) -> BTreeSet<String> {
        self.batches
            .iter()
            .flat_map(|batch| batch.files.iter().cloned())
            .collect()
    }

    pub fn verify_coverage(&self) -> Result<(), String> {
        let batch_files = self.all_batch_files();
        let listed_files: usize = self.batches.iter().map(|batch| batch.files.len()).sum();

        if listed_files != batch_files.len() {
            return Err(format!(
                "duplicate files across batches: listed {listed_files}, unique {}",
                batch_files.len()
            ));
        }

        if batch_files.len() != self.total_files {
            return Err(format!(
                "file count mismatch: batches cover {} files, manifest totalFiles is {}",
                batch_files.len(),
                self.total_files
            ));
        }

        if self.batches.len() != self.total_batches {
            return Err(format!(
                "batch count mismatch: {} batches present, totalBatches is {}",
                self.batches.len(),
                self.total_batches
            ));
        }

        Ok(())
    }
}
