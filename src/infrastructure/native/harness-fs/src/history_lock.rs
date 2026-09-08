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
    options.read(true).write(true).create_new(true).follow(FollowSymlinks::No);
    // Publish the inode exclusively, then open the existing inode on contention.
    // Never truncate or unlink it, including when another process created it.
    let file = match root.open_with(".history-quota.lock", &options) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
            options.create_new(false);
            root.open_with(".history-quota.lock", &options)?
        }
        Err(error) => return Err(error),
    }.into_std();
    let metadata = file.metadata()?;
    if !metadata.is_file() || metadata.len() != 0 {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Invalid history lock file"));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if metadata.nlink() != 1 {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "History lock must not share an inode"));
        }
    }
    file.try_lock().map_err(|error| match error {
        std::fs::TryLockError::WouldBlock => io::Error::new(io::ErrorKind::WouldBlock, "History storage lock is busy"),
        std::fs::TryLockError::Error(error) => io::Error::new(error.kind(), "History OS lock failed"),
    })?;
    Ok(OwnerLock(file))
}
