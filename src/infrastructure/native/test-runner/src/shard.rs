use sha2::{Digest, Sha256};

/// Returns the 1-based shard index for a batch id.
pub fn batch_shard_index(batch_id: &str, shard_count: u32) -> u32 {
    if shard_count <= 1 {
        return 1;
    }

    let hash = Sha256::digest(batch_id.as_bytes());
    let value = u32::from_be_bytes(hash[0..4].try_into().expect("sha256 produces 32 bytes"));
    ((u64::from(value) % u64::from(shard_count)) + 1) as u32
}

pub fn batch_in_shard(batch_id: &str, shard_index: u32, shard_count: u32) -> bool {
    if shard_count <= 1 {
        return true;
    }
    if shard_index == 0 || shard_index > shard_count {
        return false;
    }
    batch_shard_index(batch_id, shard_count) == shard_index
}

pub fn shard_config_from_env() -> (u32, u32) {
    let shard_count = std::env::var("LILKA_TEST_SHARD_COUNT")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(1);
    let shard_index = std::env::var("LILKA_TEST_SHARD_INDEX")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(1);
    (shard_index, shard_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn single_shard_includes_everything() {
        assert!(batch_in_shard("batch-a", 1, 1));
        assert!(batch_in_shard("batch-b", 99, 1));
    }

    #[test]
    fn shard_index_is_stable() {
        let first = batch_shard_index("pure:test/unit/foo", 4);
        let second = batch_shard_index("pure:test/unit/foo", 4);
        assert_eq!(first, second);
        assert!((1..=4).contains(&first));
    }

    #[test]
    fn shard_partition_is_deterministic() {
        let ids = ["batch-1", "batch-2", "batch-3", "batch-4", "batch-5"];
        let mut counts = [0u32; 4];
        for id in ids {
            let shard = batch_shard_index(id, 4);
            counts[(shard - 1) as usize] += 1;
        }
        assert_eq!(counts.iter().sum::<u32>(), ids.len() as u32);
    }

    #[test]
    fn invalid_shard_index_is_rejected() {
        assert!(!batch_in_shard("batch-a", 0, 4));
        assert!(!batch_in_shard("batch-a", 5, 4));
    }

    #[test]
    fn matches_node_shard_algorithm() {
        assert_eq!(batch_shard_index("e2e:test/e2e/lilka", 4), 1);
        assert_eq!(batch_shard_index("pure:test/unit/client", 4), 1);
        assert_eq!(
            batch_shard_index(
                "native-history:test/integration/server/lilka/history-capture-capacity-http.integration.test.ts",
                4
            ),
            2
        );
    }
}
