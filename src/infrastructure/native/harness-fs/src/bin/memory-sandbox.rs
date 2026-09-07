//! Dedicated launcher: restrict only the memory engine and its descendants, never the server.
#[cfg(target_os = "linux")]
mod linux {
    use std::{
        ffi::{CString, OsString},
        fs::File,
        io,
        os::{
            fd::{AsRawFd, FromRawFd, OwnedFd},
            unix::{ffi::OsStrExt, process::CommandExt},
        },
        path::{Component, Path},
        process::Command,
    };
    #[repr(C)]
    struct Ruleset {
        handled_access_fs: u64,
    }
    #[repr(C, packed)]
    struct PathRule {
        allowed_access: u64,
        parent_fd: i32,
    }
    fn check(value: libc::c_long) -> io::Result<libc::c_long> {
        if value < 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(value)
        }
    }
    fn invalid(message: &str) -> io::Error {
        io::Error::new(io::ErrorKind::InvalidInput, message)
    }
    fn capture(path: &Path) -> io::Result<OwnedFd> {
        if !path.is_absolute() {
            return Err(invalid("Isolation directory must be absolute"));
        }
        let mut current: OwnedFd = File::open("/")?.into();
        let mut count = 0;
        for component in path.components() {
            match component {
                Component::RootDir => (),
                Component::Normal(name) => {
                    let name = CString::new(name.as_bytes())
                        .map_err(|_| invalid("Invalid directory name"))?;
                    let raw = check(unsafe {
                        libc::openat(
                            current.as_raw_fd(),
                            name.as_ptr(),
                            libc::O_PATH | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                        )
                    } as libc::c_long)? as i32;
                    current = unsafe { OwnedFd::from_raw_fd(raw) };
                    count += 1;
                }
                _ => return Err(invalid("Isolation directory cannot contain traversal")),
            }
        }
        if count == 0 {
            return Err(invalid("Root filesystem cannot be an isolation directory"));
        }
        Ok(current)
    }
    fn add_rule(ruleset: &OwnedFd, directory: &OwnedFd, access: u64) -> io::Result<()> {
        let rule = PathRule {
            allowed_access: access,
            parent_fd: directory.as_raw_fd(),
        };
        check(unsafe {
            libc::syscall(
                libc::SYS_landlock_add_rule,
                ruleset.as_raw_fd(),
                1_u32,
                &rule as *const PathRule,
                0_u32,
            )
        })?;
        Ok(())
    }
    fn run() -> io::Result<()> {
        let mut args = std::env::args_os().skip(1);
        let scope = args.next().ok_or_else(|| invalid("Missing scope"))?;
        let count: usize = args
            .next()
            .and_then(|value| value.into_string().ok())
            .and_then(|value| value.parse().ok())
            .filter(|count| *count <= 32)
            .ok_or_else(|| invalid("Invalid read directory count"))?;
        let readable: Vec<OsString> = args.by_ref().take(count).collect();
        if readable.len() != count || args.next().as_deref() != Some(std::ffi::OsStr::new("--")) {
            return Err(invalid("Invalid isolation arguments"));
        }
        let program = args
            .next()
            .ok_or_else(|| invalid("Missing engine executable"))?;
        if !Path::new(&program).is_absolute() {
            return Err(invalid("Engine executable must be absolute"));
        }
        let scope = capture(Path::new(&scope))?;
        let abi = check(unsafe {
            libc::syscall(
                libc::SYS_landlock_create_ruleset,
                std::ptr::null::<Ruleset>(),
                0_usize,
                1_u32,
            )
        })?;
        if abi < 3 {
            return Err(invalid("Memory isolation requires Landlock ABI 3 or newer"));
        }
        // ABI 3 adds TRUNCATE. Older kernels cannot enforce the complete write boundary.
        let handled = (1_u64 << 15) - 1;
        let attr = Ruleset {
            handled_access_fs: handled,
        };
        let raw = check(unsafe {
            libc::syscall(
                libc::SYS_landlock_create_ruleset,
                &attr as *const Ruleset,
                std::mem::size_of::<Ruleset>(),
                0_u32,
            )
        })? as i32;
        let ruleset = unsafe { OwnedFd::from_raw_fd(raw) };
        add_rule(&ruleset, &scope, handled)?;
        for path in readable {
            let dir = capture(Path::new(&path))?;
            add_rule(&ruleset, &dir, 1 | 4 | 8)?;
        }
        check(unsafe { libc::fchdir(scope.as_raw_fd()) } as libc::c_long)?;
        check(unsafe { libc::prctl(libc::PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) } as libc::c_long)?;
        check(unsafe {
            libc::syscall(libc::SYS_landlock_restrict_self, ruleset.as_raw_fd(), 0_u32)
        })?;
        drop(ruleset);
        drop(scope);
        Err(Command::new(program).args(args).exec())
    }
    pub fn main() {
        if let Err(error) = run() {
            eprintln!("Memory filesystem isolation failed: {error}");
            std::process::exit(1);
        }
    }
}
#[cfg(target_os = "linux")]
fn main() {
    linux::main();
}
#[cfg(not(target_os = "linux"))]
fn main() {
    eprintln!("This memory isolation launcher requires Linux.");
    std::process::exit(1);
}
