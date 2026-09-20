use cap_fs_ext::{FollowSymlinks, OpenOptionsFollowExt};
use cap_std::fs::{Dir, OpenOptions};
use std::{fs::File, io};

/// Cooperative OS lock in the already captured owner directory. Keep this
/// handle alive through measurement and publication; never unlink the lock file
/// (doing so could create a second lock inode while a writer still holds it).
/// This primitive alone does not protect writers that have not adopted it.
pub(crate) struct OwnerLock(File);

impl Drop for OwnerLock {
    fn drop(&mut self) {
        // Explicit unlock also releases the shared open-file-description lock
        // if another thread briefly forked while this handle was live.
        let _ = self.0.unlock();
    }
}

pub(crate) fn try_owner_lock(root: &Dir) -> io::Result<OwnerLock> {
    let mut options = OpenOptions::new();
    options
        .read(true)
        .write(true)
        .create_new(true)
        .follow(FollowSymlinks::No);
    // Publish the inode exclusively, then open the existing inode on contention.
    // Never truncate or unlink it, including when another process created it.
    let file = match root.open_with(".history-quota.lock", &options) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
            options.create_new(false);
            root.open_with(".history-quota.lock", &options)?
        }
        Err(error) => return Err(error),
    }
    .into_std();
    let metadata = file.metadata()?;
    if !metadata.is_file() || metadata.len() != 0 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Invalid history lock file",
        ));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if metadata.nlink() != 1 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "History lock must not share an inode",
            ));
        }
    }
    file.try_lock().map_err(|error| match error {
        std::fs::TryLockError::WouldBlock => {
            io::Error::new(io::ErrorKind::WouldBlock, "History storage lock is busy")
        }
        std::fs::TryLockError::Error(error) => {
            io::Error::new(error.kind(), "History OS lock failed")
        }
    })?;
    Ok(OwnerLock(file))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use cap_std::ambient_authority;

    #[test]
    fn drop_unlocks_even_when_another_handle_keeps_the_description_alive() {
        let path = std::env::temp_dir().join(format!("lilka-owner-lock-{}", std::process::id()));
        std::fs::create_dir_all(&path).unwrap();
        let root = Dir::open_ambient_dir(&path, ambient_authority()).unwrap();
        let owner = try_owner_lock(&root).unwrap();
        let inherited = owner.0.try_clone().unwrap();
        assert!(
            matches!(try_owner_lock(&root), Err(error) if error.kind() == io::ErrorKind::WouldBlock)
        );
        drop(owner);
        // Closing one descriptor alone does not release a lock held by its clone.
        let next_owner =
            try_owner_lock(&root).expect("Drop must explicitly unlock the shared description");
        drop(next_owner);
        drop(inherited);
        drop(root);
        std::fs::remove_dir_all(path).unwrap();
    }
}
