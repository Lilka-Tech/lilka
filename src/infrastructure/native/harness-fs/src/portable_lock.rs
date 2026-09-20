use cap_fs_ext::{FollowSymlinks, OpenOptionsFollowExt};
use cap_std::fs::OpenOptions;
use napi_derive::napi;
use std::{fs::File, io, path::Path};

/// A persistent inode guarded by the kernel, released even on SIGKILL. Never
/// unlink a lock file: doing that lets another writer lock a different inode.
#[napi]
pub struct PortableLock {
    file: Option<File>,
}

#[napi]
impl PortableLock {
    #[napi]
    pub fn release(&mut self) {
        if let Some(file) = self.file.take() {
            let _ = file.unlock();
        }
    }
}
impl Drop for PortableLock {
    fn drop(&mut self) {
        self.release();
    }
}

#[napi]
pub fn try_portable_lock(root: String, name: String) -> napi::Result<Option<PortableLock>> {
    fn acquire(root: &str, name: &str) -> io::Result<Option<PortableLock>> {
        if name.is_empty()
            || name.contains('/')
            || name.contains('\\')
            || name == "."
            || name == ".."
        {
            return Err(super::invalid("Invalid portable lock name"));
        }
        let root = super::open_root(Path::new(root), true)?;
        let mut options = OpenOptions::new();
        options
            .read(true)
            .write(true)
            .create(true)
            .follow(FollowSymlinks::No);
        let file = root.open_with(name, &options)?.into_std();
        if !file.metadata()?.is_file() || file.metadata()?.len() != 0 {
            return Err(super::invalid("Invalid portable lock inode"));
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            if file.metadata()?.nlink() != 1 {
                return Err(super::invalid("Portable lock inode is shared"));
            }
        }
        match file.try_lock() {
            Ok(()) => Ok(Some(PortableLock { file: Some(file) })),
            Err(std::fs::TryLockError::WouldBlock) => Ok(None),
            Err(std::fs::TryLockError::Error(error)) => Err(error),
        }
    }
    acquire(&root, &name).map_err(|error| napi::Error::from_reason(error.to_string()))
}
