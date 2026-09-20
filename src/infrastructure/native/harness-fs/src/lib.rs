//! Harness I/O stays relative to opened directories. Never reopen a validated
//! resource through its ambient absolute path: ancestors may have been replaced.
use cap_fs_ext::{DirExt, FollowSymlinks, OpenOptionsFollowExt};
mod history_lock;
mod portable_lock;
use cap_std::{
    ambient_authority,
    fs::{Dir, OpenOptions},
};
use napi::{bindgen_prelude::AsyncTask, Env, Task};
use napi_derive::napi;
use serde_json::{json, Value};
use std::{
    io::{self, Read, Write},
    path::{Component, Path},
};

fn invalid(message: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, message)
}

fn segments(path: &Path) -> io::Result<Vec<std::ffi::OsString>> {
    path.components()
        .map(|component| match component {
            Component::Normal(name) => Ok(name.to_owned()),
            _ => Err(invalid("Unsafe harness relative path")),
        })
        .collect()
}

fn descend(mut dir: Dir, parts: &[std::ffi::OsString], create: bool) -> io::Result<Dir> {
    for part in parts {
        if create {
            match dir.create_dir(part) {
                Ok(()) => (),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => (),
                Err(error) => return Err(error),
            }
        }
        dir = dir.open_dir_nofollow(part)?;
    }
    Ok(dir)
}

fn open_root(root: &Path, create: bool) -> io::Result<Dir> {
    if !root.is_absolute() {
        return Err(invalid("Harness root must be absolute"));
    }
    // Only the OS-owned macOS aliases are normalized. Canonicalizing an
    // arbitrary parent here would follow a replacement symlink before capture.
    let absolute = root.to_path_buf();
    #[cfg(target_os = "macos")]
    let absolute = ["/var", "/tmp", "/etc"]
        .iter()
        .find_map(|alias| {
            root.strip_prefix(alias)
                .ok()
                .map(|rest| Path::new("/private").join(&alias[1..]).join(rest))
        })
        .unwrap_or(absolute);
    let mut anchor = std::path::PathBuf::new();
    let mut parts = Vec::new();
    for component in absolute.components() {
        match component {
            Component::Prefix(_) | Component::RootDir => anchor.push(component.as_os_str()),
            Component::Normal(name) => parts.push(name.to_owned()),
            _ => return Err(invalid("Invalid harness root")),
        }
    }
    if parts.is_empty() {
        return Err(invalid("Harness root needs a name"));
    }
    descend(
        Dir::open_ambient_dir(anchor, ambient_authority())?,
        &parts,
        create,
    )
}

fn read_document(parent: &Dir, name: &Path) -> io::Result<String> {
    read_document_bounded(parent, name, None)
}

fn read_document_bounded(parent: &Dir, name: &Path, limit: Option<u64>) -> io::Result<String> {
    let mut options = OpenOptions::new();
    options.read(true).follow(FollowSymlinks::No);
    #[cfg(unix)]
    {
        use cap_std::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NONBLOCK);
    }
    let mut file = parent.open_with(name, &options)?;
    if !file.metadata()?.is_file() {
        return Err(invalid("Harness document must be a regular file"));
    }
    let mut text = String::new();
    if let Some(limit) = limit {
        file.take(limit + 1).read_to_string(&mut text)?;
        if text.len() as u64 > limit {
            return Err(invalid("Private document exceeds read budget"));
        }
    } else {
        file.read_to_string(&mut text)?;
    }
    Ok(text)
}

fn read_binary_bounded(parent: &Dir, name: &Path, limit: u64) -> io::Result<String> {
    let mut options = OpenOptions::new();
    options.read(true).follow(FollowSymlinks::No);
    #[cfg(unix)]
    {
        use cap_std::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NONBLOCK);
    }
    let file = parent.open_with(name, &options)?;
    if !file.metadata()?.is_file() {
        return Err(invalid("Private binary must be a regular file"));
    }
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return Err(invalid("Private binary exceeds read budget"));
    }
    // Hex keeps the existing JSON transport lossless without interpreting binary
    // objects as text. No paths, subprocess arguments or Git config are accepted.
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut encoded = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        encoded.push(HEX[(byte >> 4) as usize] as char);
        encoded.push(HEX[(byte & 15) as usize] as char);
    }
    Ok(encoded)
}

fn require_no_sqlite_recovery_files(parent: &Dir) -> io::Result<()> {
    for sibling in [
        "memory.sqlite-wal",
        "memory.sqlite-shm",
        "memory.sqlite-journal",
    ] {
        match parent.symlink_metadata(sibling) {
            Ok(_) => return Err(invalid("SQLite recovery files require reconciliation")),
            Err(error) if error.kind() == io::ErrorKind::NotFound => (),
            Err(error) => return Err(error),
        }
    }
    Ok(())
}

fn decode_snapshot_hex(value: &str) -> io::Result<Vec<u8>> {
    if value.len() < 1024 || value.len() > 8 * 1024 * 1024 || value.len() % 2 != 0 {
        return Err(invalid("Invalid SQLite snapshot encoding"));
    }
    let digit = |byte: u8| match byte {
        b'0'..=b'9' => Ok(byte - b'0'),
        b'a'..=b'f' => Ok(byte - b'a' + 10),
        _ => Err(invalid("Invalid SQLite snapshot encoding")),
    };
    let mut bytes = Vec::with_capacity(value.len() / 2);
    for pair in value.as_bytes().chunks_exact(2) {
        bytes.push(digit(pair[0])? * 16 + digit(pair[1])?);
    }
    if !bytes.starts_with(b"SQLite format 3\0") {
        return Err(invalid("Invalid SQLite snapshot signature"));
    }
    Ok(bytes)
}

// Git must inherit the captured directory, never resolve the ambient path again.
#[cfg(unix)]
fn pin_git_directory(
    command: &mut std::process::Command,
    directory: &Dir,
    _: &Path,
) -> io::Result<()> {
    use std::os::{fd::AsRawFd, unix::process::CommandExt};
    let fd = directory.as_raw_fd();
    // fchdir is async-signal-safe. The directory remains alive until spawn returns.
    unsafe {
        command.pre_exec(move || {
            if libc::fchdir(fd) == -1 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        });
    }
    Ok(())
}

#[cfg(windows)]
fn lock_git_path(path: &Path) -> io::Result<Vec<std::fs::File>> {
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    let mut current = std::path::PathBuf::new();
    let mut guards = Vec::new();
    for part in path.components() {
        current.push(part.as_os_str());
        if !matches!(part, Component::Normal(_)) {
            continue;
        }
        // Denying FILE_SHARE_DELETE pins every ancestor until Git has finished.
        let file = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0x1 | 0x2)
            .custom_flags(0x02000000 | 0x00200000)
            .open(&current)?;
        let metadata = file.metadata()?;
        if !metadata.is_dir() || metadata.file_attributes() & 0x400 != 0 {
            return Err(invalid("Git directory cannot contain a reparse point"));
        }
        guards.push(file);
    }
    Ok(guards)
}

fn run_git(directory: &Dir, path: &Path, content: &str) -> io::Result<Value> {
    use std::{
        process::{Command, Stdio},
        thread,
        time::{Duration, Instant},
    };
    let args: Vec<String> =
        serde_json::from_str(content).map_err(|_| invalid("Invalid Harness Git arguments"))?;
    let allowed = args == ["init", "-b", "main"]
        || args == ["rev-parse", "--show-toplevel"]
        || (args.len() == 3 || args.len() == 5)
            && args[..3] == ["status", "--porcelain=v1", "--untracked-files=all"]
            && (args.len() == 3
                || args[3] == "--" && (args[4] == "." || segments(Path::new(&args[4])).is_ok()));
    if !allowed {
        return Err(invalid("Unsupported Harness Git operation"));
    }
    let mut command = Command::new("git");
    command
        .args(["--no-optional-locks", "-c", "core.fsmonitor=false"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if args.first().map(String::as_str) == Some("status") {
        command.args(["--work-tree", "."]);
    }
    command.args(&args);
    for (key, _) in std::env::vars_os() {
        if key.to_string_lossy().starts_with("GIT_") {
            command.env_remove(key);
        }
    }
    #[cfg(unix)]
    pin_git_directory(&mut command, directory, path)?;
    #[cfg(windows)]
    let _path_guards = {
        let guards = lock_git_path(path)?;
        command.current_dir(path);
        guards
    };
    #[cfg(not(any(unix, windows)))]
    return Err(invalid(
        "Protected Git operations are unavailable on this platform",
    ));
    let mut child = command.spawn()?;
    let stdout = child.stdout.take().unwrap();
    let stderr = child.stderr.take().unwrap();
    let read = |stream: Box<dyn Read + Send>| {
        thread::spawn(move || {
            let mut bytes = Vec::new();
            stream
                .take(4 * 1024 * 1024 + 1)
                .read_to_end(&mut bytes)
                .map(|_| bytes)
        })
    };
    let out = read(Box::new(stdout));
    let err = read(Box::new(stderr));
    let started = Instant::now();
    let (status, timed_out) = loop {
        if let Some(status) = child.try_wait()? {
            break (status, false);
        }
        if started.elapsed() >= Duration::from_secs(30) {
            let _ = child.kill();
            break (child.wait()?, true);
        }
        thread::sleep(Duration::from_millis(10));
    };
    let stdout = out
        .join()
        .map_err(|_| invalid("Cannot collect Git stdout"))??;
    let stderr = err
        .join()
        .map_err(|_| invalid("Cannot collect Git stderr"))??;
    if timed_out {
        return Err(io::Error::new(
            io::ErrorKind::TimedOut,
            "Harness Git operation timed out",
        ));
    }
    if stdout.len() > 4 * 1024 * 1024 || stderr.len() > 4 * 1024 * 1024 {
        return Err(invalid("Harness Git output limit exceeded"));
    }
    if !status.success() {
        return Err(io::Error::other(
            String::from_utf8_lossy(&stderr).into_owned(),
        ));
    }
    Ok(json!(String::from_utf8_lossy(&stdout)))
}

#[cfg(test)]
thread_local! {
    // Test-local fault, absent from the shipped addon and isolated from parallel tests.
    static HISTORY_SYNC_FAILURE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

fn sync_history_directory(dir: &Dir) -> io::Result<()> {
    #[cfg(test)]
    if HISTORY_SYNC_FAILURE.with(|fault| fault.replace(false)) {
        return Err(io::Error::other("Injected history directory sync failure"));
    }
    #[cfg(unix)]
    {
        // Linux cap-std handles may be O_PATH. Sync a readable descriptor to the
        // captured directory, not a freshly resolved ambient path.
        let mut options = OpenOptions::new();
        options.read(true).follow(FollowSymlinks::No);
        dir.open_with(".", &options)?.sync_all()
    }
    #[cfg(not(unix))]
    {
        let _ = dir;
        Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "Durable history directory publication is unavailable",
        ))
    }
}

fn private_history_usage(root: &Dir) -> io::Result<Value> {
    fn scan(
        dir: &Dir,
        top: bool,
        files: &mut u64,
        bytes: &mut u64,
        entries: &mut u64,
        started: std::time::Instant,
    ) -> io::Result<()> {
        for item in dir.entries()? {
            *entries += 1;
            if *entries > 1_000_000 || started.elapsed() > std::time::Duration::from_secs(10) {
                return Err(invalid("History inventory budget exceeded"));
            }
            let item = item?;
            let name = item.file_name();
            let text = name
                .to_str()
                .ok_or_else(|| invalid("Invalid history filename"))?;
            if text.chars().any(|c| c.is_control() || c == '\\') {
                return Err(invalid("Invalid history filename"));
            }
            let metadata = dir.symlink_metadata(&name)?;
            if metadata.file_type().is_symlink() {
                return Err(invalid("Unsafe history entry"));
            }
            if metadata.is_dir()
                && top
                && (text == "desktop-pending" || text == "desktop-status-pending")
            {
                let child = descend(dir.try_clone()?, &[name], false)?;
                scan(&child, false, files, bytes, entries, started)?;
            } else if metadata.is_file() {
                *files += 1;
                *bytes = bytes
                    .checked_add(metadata.len())
                    .ok_or_else(|| invalid("History inventory overflow"))?;
                if *bytes > 9_007_199_254_740_991 {
                    return Err(invalid("History inventory overflow"));
                }
            } else {
                return Err(invalid("Unsupported history entry"));
            }
        }
        Ok(())
    }
    let (mut files, mut bytes, mut entries) = (0, 0, 0);
    scan(
        root,
        true,
        &mut files,
        &mut bytes,
        &mut entries,
        std::time::Instant::now(),
    )?;
    Ok(json!({ "files": files, "bytes": bytes }))
}

fn perform(
    root: &str,
    relative: &str,
    operation: &str,
    content: &str,
    immutable: bool,
    temporary: &str,
) -> io::Result<Value> {
    let root_path = Path::new(root);
    let root = match open_root(
        root_path,
        operation == "ensureRoot" || operation == "ensurePrivateRoot",
    ) {
        Ok(root) => root,
        Err(error)
            if operation == "privateHistoryRemove" && error.kind() == io::ErrorKind::NotFound =>
        {
            return Ok(Value::Null)
        }
        Err(error) => return Err(error),
    };
    if operation == "privateHistoryRemove" {
        let parts = segments(Path::new(relative))?;
        if !content.is_empty() || immutable || parts.is_empty() || parts.len() > 2 {
            return Err(invalid("Invalid history removal request"));
        }
        let name = parts
            .last()
            .and_then(|value| value.to_str())
            .ok_or_else(|| invalid("Invalid history artifact name"))?;
        let suffixes: &[&str] = if parts.len() == 1 {
            &[".events.json", ".image.json"]
        } else if parts[0] == "desktop-pending" {
            &[
                ".events.json",
                ".image.json",
                ".image-expired.json",
                ".receipt.json",
                ".acked.json",
            ]
        } else if parts[0] == "desktop-status-pending" {
            &[".status.json"]
        } else {
            return Err(invalid("Invalid history removal directory"));
        };
        if name.len() > 160
            || !suffixes.iter().any(|suffix| name.ends_with(suffix))
            || !name
                .bytes()
                .all(|value| value.is_ascii_alphanumeric() || b".-".contains(&value))
        {
            return Err(invalid("Invalid history removal target"));
        }
        let _guard = history_lock::try_owner_lock(&root)?;
        // Verify synchronization support before mutating; repeat after unlink.
        sync_history_directory(&root)?;
        let parent = match descend(root.try_clone()?, &parts[..parts.len() - 1], false) {
            Ok(parent) => parent,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Value::Null),
            Err(error) => return Err(error),
        };
        sync_history_directory(&parent)?;
        match parent.symlink_metadata(name) {
            Ok(metadata) if metadata.is_file() && !metadata.file_type().is_symlink() => {
                parent.remove_file(name)?
            }
            Ok(_) => return Err(invalid("Unsafe history removal target")),
            Err(error) if error.kind() == io::ErrorKind::NotFound => (),
            Err(error) => return Err(error),
        }
        sync_history_directory(&parent)?;
        sync_history_directory(&root)?;
        return Ok(Value::Null);
    }
    let history_request = if operation == "privateHistoryWrite" {
        if content.len() > 20 * 1024 * 1024 {
            return Err(invalid("History write request exceeds budget"));
        }
        Some(
            serde_json::from_str::<Value>(content)
                .map_err(|_| invalid("Invalid history write request"))?,
        )
    } else {
        None
    };
    let mut history_guard = None;
    let content = if let Some(request) = history_request.as_ref() {
        let object = request
            .as_object()
            .ok_or_else(|| invalid("Invalid history write request"))?;
        if object.len() != 2 {
            return Err(invalid("Invalid history write fields"));
        }
        let body = object
            .get("body")
            .and_then(Value::as_str)
            .ok_or_else(|| invalid("Invalid history body"))?;
        let budget = object
            .get("maxBytes")
            .and_then(Value::as_u64)
            .filter(|value| *value <= 100 * 1024_u64.pow(3))
            .ok_or_else(|| invalid("Invalid history write budget"))?;
        let parts = segments(Path::new(relative))?;
        if parts.is_empty() || parts.len() > 2 {
            return Err(invalid("Invalid history artifact path"));
        }
        if parts.len() == 2 && parts[0] != "desktop-pending" && parts[0] != "desktop-status-pending"
        {
            return Err(invalid("Invalid history artifact directory"));
        }
        let name = parts
            .last()
            .and_then(|name| name.to_str())
            .ok_or_else(|| invalid("Invalid history artifact name"))?;
        if !name.ends_with(".json")
            || name.len() > 160
            || !name
                .bytes()
                .all(|value| value.is_ascii_alphanumeric() || b".-".contains(&value))
        {
            return Err(invalid("Invalid history artifact name"));
        }
        history_guard = Some(history_lock::try_owner_lock(&root)?);
        let existing = match descend(root.try_clone()?, &parts[..parts.len() - 1], false) {
            Ok(parent) => {
                match read_document_bounded(&parent, Path::new(name), Some(20 * 1024 * 1024)) {
                    Ok(value) => Some(value),
                    Err(error) if error.kind() == io::ErrorKind::NotFound => None,
                    Err(error) => return Err(error),
                }
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => None,
            Err(error) => return Err(error),
        };
        if existing.as_deref() == Some(body) {
            // Also reconcile a prior publication whose directory sync failed.
            let parent = descend(root.try_clone()?, &parts[..parts.len() - 1], false)?;
            sync_history_directory(&parent)?;
            sync_history_directory(&root)?;
            return Ok(Value::Null);
        }
        if immutable && existing.is_some() {
            return Err(invalid("History immutable artifact conflict"));
        }
        let used = private_history_usage(&root)
            .map_err(|error| io::Error::new(error.kind(), "History admission inventory failed"))?
            ["bytes"]
            .as_u64()
            .ok_or_else(|| invalid("Invalid history usage"))?;
        let next = used
            .checked_sub(existing.as_ref().map_or(0, |value| value.len() as u64))
            .and_then(|value| value.checked_add(body.len() as u64))
            .ok_or_else(|| invalid("History usage overflow"))?;
        if next > budget {
            return Err(io::Error::new(
                io::ErrorKind::StorageFull,
                "History storage capacity exceeded",
            ));
        }
        body
    } else {
        content
    };
    // Keep the OS handle alive until the ordinary directory-relative publication
    // below returns. No ambient-path reopen between measurement and publication.
    let _history_guard = history_guard;
    // Persist the owner entry for an immediate child spool directory as well as
    // the artifact entry itself. Ancestor creation has its own lifecycle.
    let history_root = if history_request.is_some() {
        Some(root.try_clone()?)
    } else {
        None
    };
    let operation = if history_request.is_some() {
        "write"
    } else {
        operation
    };
    if operation == "git" {
        return run_git(&root, root_path, content);
    }
    if operation == "privateHistoryUsage" {
        if !relative.is_empty() || !content.is_empty() || immutable {
            return Err(invalid("Invalid history inventory request"));
        }
        return private_history_usage(&root);
    }
    if operation == "ensurePrivateRoot" {
        #[cfg(unix)]
        {
            use cap_std::fs::PermissionsExt;
            root.set_permissions(".", cap_std::fs::Permissions::from_mode(0o700))?;
        }
        return Ok(Value::Null);
    }
    if operation == "ensureRoot" {
        return Ok(Value::Null);
    }
    let parts = segments(Path::new(relative))?;
    if parts.is_empty() && operation != "list" && operation != "listBounded" {
        return Err(invalid("Harness resource path is empty"));
    }
    if operation == "mkdir" {
        descend(root, &parts, true)?;
        return Ok(Value::Null);
    }
    if operation == "list" || operation == "listBounded" {
        let limit = if operation == "listBounded" {
            let value = content
                .parse::<usize>()
                .map_err(|_| invalid("Invalid directory budget"))?;
            if value == 0 || value > 4096 {
                return Err(invalid("Invalid directory budget"));
            }
            value
        } else {
            usize::MAX
        };
        let directory = descend(root, &parts, false)?;
        let mut entries = Vec::new();
        for entry in directory.entries()? {
            if entries.len() >= limit {
                return Err(invalid("Directory budget exceeded"));
            }
            let entry = entry?;
            let kind = entry.file_type()?;
            entries.push(json!({"name": entry.file_name().to_string_lossy(), "directory": kind.is_dir(), "file": kind.is_file(), "symbolic": kind.is_symlink()}));
        }
        return Ok(json!(entries));
    }
    let parent = descend(root, &parts[..parts.len() - 1], operation == "write")?;
    let name = Path::new(parts.last().unwrap());
    match operation {
        "replaceOperationalSqliteSnapshot" => {
            if relative != "db/memory.sqlite" || immutable || content.len() > 17 * 1024 * 1024 {
                return Err(invalid("Invalid operational SQLite replacement"));
            }
            let payload: Value = serde_json::from_str(content)
                .map_err(|_| invalid("Invalid SQLite replacement payload"))?;
            let expected = payload
                .get("expected")
                .and_then(Value::as_str)
                .ok_or_else(|| invalid("Missing SQLite precondition"))?;
            let replacement = payload
                .get("replacement")
                .and_then(Value::as_str)
                .ok_or_else(|| invalid("Missing SQLite replacement"))?;
            let _ = decode_snapshot_hex(expected)?;
            let bytes = decode_snapshot_hex(replacement)?;
            require_no_sqlite_recovery_files(&parent)?;
            if read_binary_bounded(&parent, name, 4 * 1024 * 1024)? != expected {
                return Err(invalid("SQLite snapshot changed"));
            }
            if replacement == expected {
                return Ok(Value::Null);
            }
            if segments(Path::new(temporary))?.len() != 1
                || !temporary.starts_with("memory.sqlite.")
                || !temporary.ends_with(".tmp")
            {
                return Err(invalid("Invalid SQLite temporary filename"));
            }
            let mut options = OpenOptions::new();
            options
                .write(true)
                .create_new(true)
                .follow(FollowSymlinks::No);
            #[cfg(unix)]
            {
                use cap_std::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut file = parent.open_with(temporary, &options)?;
            let result = (|| {
                file.write_all(&bytes)?;
                file.sync_all()?;
                drop(file);
                require_no_sqlite_recovery_files(&parent)?;
                if read_binary_bounded(&parent, name, 4 * 1024 * 1024)? != expected {
                    return Err(invalid("SQLite snapshot changed"));
                }
                parent.rename(temporary, &parent, name)?;
                #[cfg(unix)]
                {
                    // cap-std may hold an O_PATH directory descriptor on Linux,
                    // which cannot be fsynced. Open the captured directory itself
                    // for reading, without resolving its ambient pathname again.
                    let mut sync_options = OpenOptions::new();
                    sync_options.read(true).follow(FollowSymlinks::No);
                    parent.open_with(".", &sync_options)?.sync_all()?;
                }
                Ok(())
            })();
            let _ = parent.remove_file(temporary);
            result?;
            Ok(Value::Null)
        }
        "readOperationalSqliteSnapshot" => {
            if relative != "db/memory.sqlite" || !content.is_empty() {
                return Err(invalid("Invalid operational SQLite snapshot target"));
            }
            // The gateway must hold the stopped-store lease. These checks do
            // not claim exclusion of arbitrary external writers.
            require_no_sqlite_recovery_files(&parent)?;
            let bytes = read_binary_bounded(&parent, name, 4 * 1024 * 1024)?;
            require_no_sqlite_recovery_files(&parent)?;
            Ok(json!(bytes))
        }
        "read" => Ok(json!(read_document(&parent, name)?)),
        "readBounded" => {
            let limit = content
                .parse::<u64>()
                .map_err(|_| invalid("Invalid read budget"))?;
            if limit == 0 || limit > 16 * 1024 * 1024 {
                return Err(invalid("Invalid read budget"));
            }
            Ok(json!(read_document_bounded(&parent, name, Some(limit))?))
        }
        "readBinaryBounded" => {
            let limit = content
                .parse::<u64>()
                .map_err(|_| invalid("Invalid binary read budget"))?;
            if limit == 0 || limit > 4 * 1024 * 1024 {
                return Err(invalid("Invalid binary read budget"));
            }
            Ok(json!(read_binary_bounded(&parent, name, limit)?))
        }
        "stat" => {
            let metadata = parent.symlink_metadata(name)?;
            Ok(
                json!({ "file": metadata.is_file(), "directory": metadata.is_dir(), "symbolic": metadata.file_type().is_symlink(), "bytes": metadata.len() }),
            )
        }
        "appendIgnore" => {
            let mut options = OpenOptions::new();
            options
                .read(true)
                .append(true)
                .create(true)
                .follow(FollowSymlinks::No);
            #[cfg(unix)]
            {
                use cap_std::fs::OpenOptionsExt;
                options.mode(0o600).custom_flags(libc::O_NONBLOCK);
            }
            let mut file = parent.open_with(name, &options)?;
            if !file.metadata()?.is_file() {
                return Err(invalid("Memory ignore must be a regular file"));
            }
            let mut current = String::new();
            file.read_to_string(&mut current)?;
            if current
                .lines()
                .map(str::trim)
                .filter(|line| !line.is_empty() && !line.starts_with('#'))
                .last()
                != Some("*")
            {
                if !current.is_empty() && !current.ends_with('\n') {
                    file.write_all(b"\n")?;
                }
                file.write_all(b"*\n")?;
                file.sync_all()?;
            }
            Ok(Value::Null)
        }
        "remove" => {
            match parent.remove_file(name) {
                Ok(()) => (),
                Err(error) if error.kind() == io::ErrorKind::NotFound => (),
                Err(error) => return Err(error),
            }
            Ok(Value::Null)
        }
        "write" | "replaceChecked" => {
            // Maintenance callers hold the provider's stopped-store lock. Keep
            // comparison and publication relative to the same captured parent;
            // a separate read followed by write could resolve a replaced root.
            // This is not a CAS against arbitrary external filesystem writers.
            let replacement = if operation == "replaceChecked" {
                if immutable || content.len() > 32 * 1024 * 1024 {
                    return Err(invalid("Invalid checked replacement"));
                }
                Some(
                    serde_json::from_str::<Value>(content)
                        .map_err(|_| invalid("Invalid checked replacement"))?,
                )
            } else {
                None
            };
            let content = if let Some(value) = replacement.as_ref() {
                let expected = value
                    .get("expected")
                    .and_then(Value::as_str)
                    .ok_or_else(|| invalid("Invalid replacement precondition"))?;
                let next = value
                    .get("replacement")
                    .and_then(Value::as_str)
                    .ok_or_else(|| invalid("Invalid replacement content"))?;
                if expected.len() > 8 * 1024 * 1024 || next.len() > 8 * 1024 * 1024 {
                    return Err(invalid("Checked replacement exceeds budget"));
                }
                if read_document_bounded(&parent, name, Some(8 * 1024 * 1024))? != expected {
                    return Err(invalid("Checked replacement precondition changed"));
                }
                if next == expected {
                    return Ok(Value::Null);
                }
                next
            } else {
                content
            };
            if replacement.is_none() {
                match read_document(&parent, name) {
                    Ok(current) if current == content => return Ok(Value::Null),
                    Ok(_) if immutable => {
                        return Err(invalid(
                            "Immutable harness entry already exists with different content",
                        ))
                    }
                    Ok(_) => (),
                    Err(error) if error.kind() == io::ErrorKind::NotFound => (),
                    Err(error) => return Err(error),
                }
            }
            let temporary_parts = segments(Path::new(temporary))?;
            if temporary_parts.len() != 1 {
                return Err(invalid("Invalid harness temporary filename"));
            }
            let mut options = OpenOptions::new();
            options
                .write(true)
                .create_new(true)
                .follow(FollowSymlinks::No);
            #[cfg(unix)]
            {
                use cap_std::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            // Only remove the temporary file if this operation created it.
            let mut file = parent.open_with(temporary, &options)?;
            let result = (|| {
                file.write_all(content.as_bytes())?;
                file.sync_all()?;
                drop(file);
                if immutable {
                    // An immutable entry must also resist another writer racing
                    // between the comparison above and publication.
                    match parent.hard_link(temporary, &parent, name) {
                        Ok(()) => Ok(()),
                        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                            if read_document(&parent, name)? == content {
                                Ok(())
                            } else {
                                Err(invalid(
                                    "Immutable harness entry already exists with different content",
                                ))
                            }
                        }
                        Err(error) => Err(error),
                    }
                } else {
                    parent.rename(temporary, &parent, name)
                }
            })();
            let _ = parent.remove_file(temporary);
            result?;
            if let Some(owner) = history_root.as_ref() {
                sync_history_directory(&parent)?;
                sync_history_directory(owner)?;
            }
            Ok(Value::Null)
        }
        _ => Err(invalid("Unknown harness filesystem operation")),
    }
}

pub struct HarnessIo {
    root: String,
    relative: String,
    operation: String,
    content: String,
    immutable: bool,
    temporary: String,
}
impl Task for HarnessIo {
    type Output = String;
    type JsValue = String;
    fn compute(&mut self) -> napi::Result<String> {
        let response = match perform(
            &self.root,
            &self.relative,
            &self.operation,
            &self.content,
            self.immutable,
            &self.temporary,
        ) {
            Ok(value) => json!({"value": value}),
            Err(error) => json!({"error": error.to_string(), "code": match error.kind() {
                io::ErrorKind::NotFound => "ENOENT",
                io::ErrorKind::PermissionDenied => "EACCES",
                io::ErrorKind::AlreadyExists => "EEXIST",
                io::ErrorKind::StorageFull => "HISTORY_STORAGE_CAPACITY",
                io::ErrorKind::WouldBlock => "HISTORY_STORAGE_BUSY",
                _ => "HARNESS_FILESYSTEM_ERROR",
            }}),
        };
        Ok(response.to_string())
    }
    fn resolve(&mut self, _: Env, output: String) -> napi::Result<String> {
        Ok(output)
    }
}
#[napi]
pub fn harness_io(
    root: String,
    relative: String,
    operation: String,
    content: String,
    immutable: bool,
    temporary: String,
) -> AsyncTask<HarnessIo> {
    AsyncTask::new(HarnessIo {
        root,
        relative,
        operation,
        content,
        immutable,
        temporary,
    })
}

#[cfg(all(test, unix))]
mod git_tests {
    use super::*;
    #[test]
    fn history_remove_shares_lock_and_preserves_unsafe_targets() {
        let fixture = Fixture::new();
        let path = fixture.0.to_str().unwrap();
        let root = open_root(&fixture.0, false).unwrap();
        fs::write(fixture.0.join("record.events.json"), b"{}").unwrap();
        let remove =
            |name: &str| perform(path, name, "privateHistoryRemove", "", false, "unused.tmp");
        let held = history_lock::try_owner_lock(&root).unwrap();
        assert_eq!(
            remove("record.events.json").unwrap_err().kind(),
            io::ErrorKind::WouldBlock
        );
        assert!(fixture.0.join("record.events.json").exists());
        drop(held);
        HISTORY_SYNC_FAILURE.with(|fault| fault.set(true));
        assert!(remove("record.events.json").is_err());
        assert!(fixture.0.join("record.events.json").exists());
        remove("record.events.json").unwrap();
        remove("record.events.json").unwrap();
        assert!(!fixture.0.join("record.events.json").exists());
        assert!(remove(".history-quota.lock").is_err());
        assert!(remove("../record.events.json").is_err());
        fs::write(fixture.0.join("outside"), b"preserve").unwrap();
        std::os::unix::fs::symlink("outside", fixture.0.join("link.image.json")).unwrap();
        assert!(remove("link.image.json").is_err());
        assert_eq!(fs::read(fixture.0.join("outside")).unwrap(), b"preserve");
    }
    #[test]
    fn history_sync_failure_preserves_publication_and_retry_reconciles() {
        let fixture = Fixture::new();
        let path = fixture.0.to_str().unwrap();
        let write = |body: &str, budget: u64| {
            perform(
                path,
                "desktop-pending/event.json",
                "privateHistoryWrite",
                &json!({"body": body, "maxBytes": budget}).to_string(),
                true,
                "sync-test.tmp",
            )
        };
        HISTORY_SYNC_FAILURE.with(|fault| fault.set(true));
        assert_eq!(write("{}", 2).unwrap_err().kind(), io::ErrorKind::Other);
        assert_eq!(
            fs::read(fixture.0.join("desktop-pending/event.json")).unwrap(),
            b"{}"
        );
        assert!(!fixture.0.join("desktop-pending/sync-test.tmp").exists());
        // A retry is not a silent success if durability still cannot be confirmed.
        HISTORY_SYNC_FAILURE.with(|fault| fault.set(true));
        assert_eq!(write("{}", 0).unwrap_err().kind(), io::ErrorKind::Other);
        write("{}", 0).unwrap();
        assert!(write("different", 100).is_err());
        assert_eq!(
            fs::read(fixture.0.join("desktop-pending/event.json")).unwrap(),
            b"{}"
        );
        let root = open_root(&fixture.0, false).unwrap();
        assert_eq!(private_history_usage(&root).unwrap()["bytes"], 2);
        assert!(history_lock::try_owner_lock(&root).is_ok());
    }
    #[test]
    fn history_write_holds_quota_lock_and_counts_other_artifacts() {
        let fixture = Fixture::new();
        let root = open_root(&fixture.0, false).unwrap();
        let path = fixture.0.to_str().unwrap();
        let write = |name: &str, body: &str, max: u64| {
            perform(
                path,
                name,
                "privateHistoryWrite",
                &json!({"body": body, "maxBytes": max}).to_string(),
                true,
                "quota-test.tmp",
            )
        };
        let held = history_lock::try_owner_lock(&root).unwrap();
        assert_eq!(
            write("first.json", "{}", 4).unwrap_err().kind(),
            io::ErrorKind::WouldBlock
        );
        assert!(!fixture.0.join("first.json").exists());
        drop(held);
        write("first.json", "{}", 4).unwrap();
        write("desktop-pending/next.json", "{}", 4).unwrap();
        assert!(write("third.json", "{}", 4).is_err());
        assert!(!fixture.0.join("third.json").exists());
        write("first.json", "{}", 0).unwrap(); // idempotent, no new capacity
        assert!(write("first.json", "changed", 100).is_err());
        assert!(write("../escape.json", "{}", 100).is_err());
        assert!(write(".history-quota.lock", "{}", 100).is_err());
        assert_eq!(
            fs::read_to_string(fixture.0.join("first.json")).unwrap(),
            "{}"
        );
    }
    #[test]
    fn history_lock_child_fixture() {
        let Some(path) = std::env::var_os("LILKA_NATIVE_LOCK_FIXTURE") else {
            return;
        };
        let path = PathBuf::from(path);
        let root = open_root(&path, false).unwrap();
        let _lock = history_lock::try_owner_lock(&root).unwrap();
        fs::write(path.join("ready"), b"locked").unwrap();
        std::thread::sleep(std::time::Duration::from_secs(30));
    }

    #[test]
    fn history_lock_survives_contention_and_releases_after_process_death() {
        struct ChildGuard(std::process::Child);
        impl Drop for ChildGuard {
            fn drop(&mut self) {
                let _ = self.0.kill();
                let _ = self.0.wait();
            }
        }
        let fixture = Fixture::new();
        let root = open_root(&fixture.0, false).unwrap();
        let mut child = ChildGuard(
            std::process::Command::new(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    "git_tests::history_lock_child_fixture",
                    "--nocapture",
                ])
                .env("LILKA_NATIVE_LOCK_FIXTURE", &fixture.0)
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .spawn()
                .unwrap(),
        );
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while !fixture.0.join("ready").exists() {
            assert!(
                std::time::Instant::now() < deadline,
                "child did not acquire lock"
            );
            assert!(
                child.0.try_wait().unwrap().is_none(),
                "child exited before locking"
            );
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        assert!(history_lock::try_owner_lock(&root).is_err());
        child.0.kill().unwrap();
        child.0.wait().unwrap();
        let recovered = history_lock::try_owner_lock(&root).unwrap();
        assert!(fixture.0.join(".history-quota.lock").exists());
        drop(recovered);
    }
    #[test]
    fn history_owner_lock_excludes_other_handles_and_releases_on_drop() {
        let fixture = Fixture::new();
        let root = open_root(&fixture.0, true).unwrap();
        let first = history_lock::try_owner_lock(&root).unwrap();
        assert!(history_lock::try_owner_lock(&root).is_err());
        drop(first);
        let second = history_lock::try_owner_lock(&root).unwrap();
        drop(second);
        std::fs::remove_file(fixture.0.join(".history-quota.lock")).unwrap();
        std::os::unix::fs::symlink("outside", fixture.0.join(".history-quota.lock")).unwrap();
        assert!(history_lock::try_owner_lock(&root).is_err());
        assert!(!fixture.0.join("outside").exists());
        std::fs::remove_file(fixture.0.join(".history-quota.lock")).unwrap();
        std::fs::write(fixture.0.join("outside"), b"").unwrap();
        std::fs::hard_link(
            fixture.0.join("outside"),
            fixture.0.join(".history-quota.lock"),
        )
        .unwrap();
        assert!(history_lock::try_owner_lock(&root).is_err());
        assert_eq!(std::fs::read(fixture.0.join("outside")).unwrap(), b"");
    }
    use std::{
        fs,
        path::PathBuf,
        time::{SystemTime, UNIX_EPOCH},
    };
    struct Fixture(PathBuf);
    static FIXTURE_SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    impl Fixture {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "lilka-native-git-{}-{}-{}",
                std::process::id(),
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap()
                    .as_nanos(),
                FIXTURE_SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
            ));
            fs::create_dir(&path).unwrap();
            Self(path)
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    #[test]
    fn private_usage_streams_beyond_listing_budget_and_rejects_nested_directories() {
        let fixture = Fixture::new();
        let root = fixture.0.to_str().unwrap();
        for index in 0..4097 {
            fs::write(fixture.0.join(format!("file-{index}")), b"x").unwrap();
        }
        let usage = || perform(root, "", "privateHistoryUsage", "", false, "unused");
        assert_eq!(usage().unwrap(), json!({"files": 4097, "bytes": 4097}));
        fs::create_dir(fixture.0.join("desktop-pending")).unwrap();
        fs::write(fixture.0.join("desktop-pending/receipt"), b"abc").unwrap();
        assert_eq!(usage().unwrap(), json!({"files": 4098, "bytes": 4100}));
        fs::create_dir(fixture.0.join("desktop-pending/unexpected")).unwrap();
        assert!(usage().is_err());
        assert!(perform(root, "other", "privateHistoryUsage", "", false, "unused").is_err());
    }
    #[test]
    fn sqlite_replacement_checks_original_and_preserves_recovery_files() {
        let fixture = Fixture::new();
        let root = fixture.0.to_str().unwrap();
        fs::create_dir(fixture.0.join("db")).unwrap();
        let path = fixture.0.join("db/memory.sqlite");
        let mut bytes = vec![0u8; 512];
        bytes[..16].copy_from_slice(b"SQLite format 3\0");
        fs::write(&path, &bytes).unwrap();
        let expected = perform(
            root,
            "db/memory.sqlite",
            "readOperationalSqliteSnapshot",
            "",
            false,
            "unused",
        )
        .unwrap()
        .as_str()
        .unwrap()
        .to_owned();
        let mut next = expected.clone();
        next.replace_range(1022..1024, "ff");
        let payload = json!({"expected": expected, "replacement": next}).to_string();
        let replace = || {
            perform(
                root,
                "db/memory.sqlite",
                "replaceOperationalSqliteSnapshot",
                &payload,
                false,
                "memory.sqlite.fixture.tmp",
            )
        };
        fs::write(fixture.0.join("db/memory.sqlite-wal"), "recovery").unwrap();
        assert!(replace().is_err());
        assert_eq!(fs::read(&path).unwrap(), bytes);
        fs::remove_file(fixture.0.join("db/memory.sqlite-wal")).unwrap();
        replace().expect("publish SQLite replacement and sync directory");
        assert_eq!(fs::read(&path).unwrap()[511], 255);
        assert!(replace().is_err());
        assert!(!fixture.0.join("db/memory.sqlite.fixture.tmp").exists());
    }
    #[test]
    fn sqlite_snapshot_encoding_enforces_size_parity_and_signature() {
        // Match the operational memory snapshot contract: 512 bytes through 4 MiB.
        let encoded = |length: usize| {
            let mut hex = "00".repeat(length);
            hex.replace_range(..32, "53514c69746520666f726d6174203300");
            hex
        };
        for length in [512, 4 * 1024 * 1024] {
            let mut hex = encoded(length);
            hex.replace_range(hex.len() - 2.., "ff");
            let decoded = decode_snapshot_hex(&hex).unwrap();
            assert_eq!(decoded.len(), length);
            assert_eq!(&decoded[..16], b"SQLite format 3\0");
            assert!(decoded[16..length - 1].iter().all(|byte| *byte == 0));
            assert_eq!(decoded[length - 1], 255);
        }
        let valid = encoded(512);
        let mut invalid_digit = valid.clone();
        invalid_digit.replace_range(100..102, "gg");
        let mut invalid_signature = valid.clone();
        invalid_signature.replace_range(..2, "00");
        for invalid in [
            encoded(511),
            encoded(4 * 1024 * 1024 + 1),
            format!("{valid}0"),
            invalid_digit,
            invalid_signature,
        ] {
            assert_eq!(
                decode_snapshot_hex(&invalid).unwrap_err().kind(),
                io::ErrorKind::InvalidInput
            );
        }
    }

    #[test]
    fn sqlite_snapshot_refuses_any_recovery_file() {
        let fixture = Fixture::new();
        let root = fixture.0.to_str().unwrap();
        fs::create_dir(fixture.0.join("db")).unwrap();
        fs::write(fixture.0.join("db/memory.sqlite"), [0, 255]).unwrap();
        let read = || {
            perform(
                root,
                "db/memory.sqlite",
                "readOperationalSqliteSnapshot",
                "",
                false,
                "unused",
            )
        };
        assert_eq!(read().unwrap(), json!("00ff"));
        for suffix in ["wal", "shm", "journal"] {
            let sibling = fixture.0.join(format!("db/memory.sqlite-{suffix}"));
            fs::write(&sibling, "").unwrap();
            assert!(read().is_err());
            fs::remove_file(&sibling).unwrap();
        }
        std::os::unix::fs::symlink(
            fixture.0.join("missing"),
            fixture.0.join("db/memory.sqlite-wal"),
        )
        .unwrap();
        assert!(read().is_err());
        assert!(perform(
            root,
            "other.sqlite",
            "readOperationalSqliteSnapshot",
            "",
            false,
            "unused"
        )
        .is_err());
    }
    #[test]
    fn directory_listing_is_bounded_before_materializing_all_entries() {
        let fixture = Fixture::new();
        let root = fixture.0.to_str().unwrap();
        fs::write(fixture.0.join("one"), "").unwrap();
        fs::write(fixture.0.join("two"), "").unwrap();
        let list = |limit: &str| perform(root, "", "listBounded", limit, false, "unused");
        assert_eq!(list("2").unwrap().as_array().unwrap().len(), 2);
        assert!(list("1").is_err());
        assert!(list("0").is_err());
        assert!(list("4097").is_err());
        assert!(list("invalid").is_err());
    }
    #[test]
    fn binary_reads_are_lossless_bounded_and_do_not_follow_links() {
        let fixture = Fixture::new();
        let root = fixture.0.to_str().unwrap();
        fs::write(fixture.0.join("object"), [0, 255, 128, 13, 10]).unwrap();
        let read = |relative: &str, limit: &str| {
            perform(root, relative, "readBinaryBounded", limit, false, "unused")
        };
        assert_eq!(read("object", "5").unwrap(), json!("00ff800d0a"));
        assert!(read("object", "4").is_err());
        assert!(read("object", "0").is_err());
        assert!(read("object", "4194305").is_err());
        assert!(read("object", "-1").is_err());
        assert!(read("../object", "5").is_err());
        fs::create_dir(fixture.0.join("directory")).unwrap();
        assert!(read("directory", "5").is_err());
        std::os::unix::fs::symlink(fixture.0.join("object"), fixture.0.join("link")).unwrap();
        assert!(read("link", "5").is_err());
    }
    #[test]
    fn checked_replacement_preserves_changed_missing_and_symlink_targets() {
        let fixture = Fixture::new();
        let root = fixture.0.to_str().unwrap();
        fs::write(fixture.0.join("wal"), "old").unwrap();
        let replace = |expected: &str, replacement: &str| {
            perform(
                root,
                "wal",
                "replaceChecked",
                &json!({"expected": expected, "replacement": replacement}).to_string(),
                false,
                "wal.tmp",
            )
        };
        assert!(replace("old", "new").is_ok());
        assert_eq!(fs::read_to_string(fixture.0.join("wal")).unwrap(), "new");
        assert!(replace("old", "stale").is_err());
        assert_eq!(fs::read_to_string(fixture.0.join("wal")).unwrap(), "new");
        assert!(!fixture.0.join("wal.tmp").exists());
        fs::remove_file(fixture.0.join("wal")).unwrap();
        assert!(replace("", "missing").is_err());
        assert!(!fixture.0.join("wal").exists());
        fs::write(fixture.0.join("other"), "outside").unwrap();
        std::os::unix::fs::symlink(fixture.0.join("other"), fixture.0.join("wal")).unwrap();
        assert!(replace("outside", "changed").is_err());
        assert_eq!(
            fs::read_to_string(fixture.0.join("other")).unwrap(),
            "outside"
        );
    }

    #[test]
    fn captured_git_status_does_not_follow_replaced_root() {
        let fixture = Fixture::new();
        let root = fixture.0.join("root");
        let outside = fixture.0.join("outside");
        let moved = fixture.0.join("original");
        fs::create_dir(&root).unwrap();
        fs::create_dir(&outside).unwrap();
        let captured = open_root(&root, false).unwrap();
        run_git(&captured, &root, r#"["init","-b","main"]"#).unwrap();
        let other = open_root(&outside, false).unwrap();
        run_git(&other, &outside, r#"["init","-b","main"]"#).unwrap();
        fs::write(root.join("inside.txt"), "inside").unwrap();
        fs::write(outside.join("external.txt"), "outside").unwrap();
        fs::rename(&root, &moved).unwrap();
        std::os::unix::fs::symlink(&outside, &root).unwrap();
        let status = run_git(
            &captured,
            &root,
            r#"["status","--porcelain=v1","--untracked-files=all"]"#,
        )
        .unwrap();
        let status = status.as_str().unwrap();
        assert!(status.contains("inside.txt"));
        assert!(!status.contains("external.txt"));
    }
    #[test]
    fn captured_git_init_writes_only_to_original_directory() {
        let fixture = Fixture::new();
        let root = fixture.0.join("root");
        let outside = fixture.0.join("outside");
        let moved = fixture.0.join("original");
        fs::create_dir(&root).unwrap();
        fs::create_dir(&outside).unwrap();
        let captured = open_root(&root, false).unwrap();
        fs::rename(&root, &moved).unwrap();
        std::os::unix::fs::symlink(&outside, &root).unwrap();
        run_git(&captured, &root, r#"["init","-b","main"]"#).unwrap();
        assert!(moved.join(".git/HEAD").is_file());
        assert!(!outside.join(".git").exists());
    }
    #[test]
    fn git_rejects_unapproved_commands_and_parent_pathspecs() {
        let fixture = Fixture::new();
        let captured = open_root(&fixture.0, false).unwrap();
        for args in [
            r#"["push"]"#,
            r#"["status","--porcelain=v1","--untracked-files=all","--","../outside"]"#,
            "[]",
        ] {
            assert!(run_git(&captured, &fixture.0, args).is_err());
        }
    }
}
