#!/usr/bin/env python3
"""
PTY bridge helper.

Spawns an interactive shell inside a real Unix PTY and bridges its master fd
to the parent process via stdin/stdout. A side-channel on fd 3 receives JSON
control messages (currently: resize).

Why this exists: node-pty's native binding is broken under Bun on macOS — the
PTY master fd becomes EBADF immediately after spawn, causing every ioctl
(including resize) to fail and the child shell to receive SIGHUP. Python's
built-in `pty` module works fine, so we delegate the PTY work to a Python
subprocess and Bun just shuffles bytes through pipes.

Protocol
--------
fd 0 (stdin)  : raw bytes to write to the PTY master (terminal input)
fd 1 (stdout) : raw bytes read from the PTY master  (terminal output)
fd 2 (stderr) : Python diagnostics (never seen by the user under normal use)
fd 3 (control): newline-delimited JSON messages, currently:
                {"type": "resize", "cols": <int>, "rows": <int>}

Environment
-----------
PTY_COLS  : initial columns (default 80)
PTY_ROWS  : initial rows    (default 24)
PTY_SHELL : shell to exec   (default $SHELL or /bin/zsh)
PTY_CWD   : working directory for the shell (default $HOME)
"""
import errno
import fcntl
import json
import os
import pty
import select
import struct
import sys
import termios


def parse_int_env(key: str, default: int) -> int:
    try:
        return int(os.environ.get(key, str(default)))
    except ValueError:
        return default


def set_winsize(fd: int, cols: int, rows: int) -> None:
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
    except OSError as e:
        if e.errno != errno.EPIPE:
            raise


def main() -> int:
    cols = parse_int_env("PTY_COLS", 80)
    rows = parse_int_env("PTY_ROWS", 24)
    shell = os.environ.get("PTY_SHELL") or os.environ.get("SHELL") or "/bin/zsh"
    cwd = os.environ.get("PTY_CWD") or os.path.expanduser("~")

    try:
        os.chdir(cwd)
    except OSError as e:
        if e.errno != errno.EPIPE:
            raise

    pid, master_fd = pty.fork()
    if pid == 0:
        # Child: become the shell. The PTY slave is wired up as stdin/out/err.
        env = os.environ.copy()
        env.setdefault("TERM", "xterm-256color")
        os.execvpe(shell, [shell, "-i"], env)
        # Unreachable
        return 0

    set_winsize(master_fd, cols, rows)

    stdin_fd = sys.stdin.fileno()
    stdout_fd = sys.stdout.fileno()
    # The control channel on fd 3 is optional — only present when the parent
    # opens it. If not present, the read will fail with OSError and we just
    # skip it.
    control_fd = 3
    try:
        os.fstat(control_fd)
        has_control = True
    except OSError:
        has_control = False

    control_buffer = b""
    read_set = [master_fd, stdin_fd] + ([control_fd] if has_control else [])

    while True:
        try:
            readable, _, _ = select.select(read_set, [], [])
        except (OSError, KeyboardInterrupt):
            break

        if master_fd in readable:
            try:
                data = os.read(master_fd, 4096)
            except OSError as e:
                if e.errno != errno.EPIPE:
                    raise
                data = b""
            if not data:
                break
            try:
                os.write(stdout_fd, data)
            except OSError as e:
                if e.errno != errno.EPIPE:
                    raise
                break

        if stdin_fd in readable:
            try:
                data = os.read(stdin_fd, 4096)
            except OSError as e:
                if e.errno != errno.EPIPE:
                    raise
                data = b""
            if not data:
                break
            try:
                os.write(master_fd, data)
            except OSError as e:
                if e.errno != errno.EPIPE:
                    raise
                break

        if has_control and control_fd in readable:
            try:
                chunk = os.read(control_fd, 4096)
            except OSError:
                chunk = b""
            if not chunk:
                # Parent closed control channel — keep running, just stop watching it.
                has_control = False
                read_set = [master_fd, stdin_fd]
                continue
            control_buffer += chunk
            while b"\n" in control_buffer:
                line, control_buffer = control_buffer.split(b"\n", 1)
                line = line.strip()
                if not line:
                    continue
                try:
                    msg = json.loads(line.decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError):
                    continue
                if msg.get("type") == "resize":
                    cols = int(msg.get("cols", cols))
                    rows = int(msg.get("rows", rows))
                    set_winsize(master_fd, cols, rows)
            # Cap unbounded control buffer growth at 8KB.
            control_buffer = control_buffer[-8192:]

    try:
        os.waitpid(pid, 0)
    except OSError as e:
        if e.errno != errno.EPIPE:
            raise
    return 0


if __name__ == "__main__":
    sys.exit(main())
