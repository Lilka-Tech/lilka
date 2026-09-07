//! Harness I/O stays relative to opened directories. Never reopen a validated
//! resource through its ambient absolute path: ancestors may have been replaced.
use cap_fs_ext::{DirExt, FollowSymlinks, OpenOptionsFollowExt};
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
    file.read_to_string(&mut text)?;
    Ok(text)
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

fn perform(
    root: &str,
    relative: &str,
    operation: &str,
    content: &str,
    immutable: bool,
    temporary: &str,
) -> io::Result<Value> {
    let root_path = Path::new(root);
    let root = open_root(
        root_path,
        operation == "ensureRoot" || operation == "ensurePrivateRoot",
    )?;
    if operation == "git" {
        return run_git(&root, root_path, content);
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
    if parts.is_empty() && operation != "list" {
        return Err(invalid("Harness resource path is empty"));
    }
    if operation == "mkdir" {
        descend(root, &parts, true)?;
        return Ok(Value::Null);
    }
    if operation == "list" {
        let directory = descend(root, &parts, false)?;
        let mut entries = Vec::new();
        for entry in directory.entries()? {
            let entry = entry?;
            let kind = entry.file_type()?;
            entries.push(json!({"name": entry.file_name().to_string_lossy(), "directory": kind.is_dir(), "file": kind.is_file(), "symbolic": kind.is_symlink()}));
        }
        return Ok(json!(entries));
    }
    let parent = descend(root, &parts[..parts.len() - 1], operation == "write")?;
    let name = Path::new(parts.last().unwrap());
    match operation {
        "read" => Ok(json!(read_document(&parent, name)?)),
        "stat" => {
            let metadata = parent.symlink_metadata(name)?;
            Ok(
                json!({ "file": metadata.is_file(), "directory": metadata.is_dir(), "symbolic": metadata.file_type().is_symlink() }),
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
        "write" => {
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
    use std::{
        fs,
        path::PathBuf,
        time::{SystemTime, UNIX_EPOCH},
    };
    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "lilka-native-git-{}-{}",
                std::process::id(),
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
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
