# Terminal

## Purpose
Provides real terminal/shell session management with process lifecycle control (spawn, input, output, terminate) for in-app command execution.

## Responsibilities
- Spawn new terminal sessions with configurable shells
- Send input to running processes
- Receive and stream process output (stdout/stderr)
- Manage process lifecycle (kill, signal, resize)
- Track session state (running, exited, error)

## Domain Rules
- Terminal sessions are scoped to the user's workspace
- Processes can be terminated at any time via kill signal
- Output is streamed in real-time with ANSI escape code support
- Session state persists until explicitly closed
- Terminal sessions have independent working directories

## User Stories
- As a user, I want to run commands in a terminal panel within the app
- As a user, I want to see real-time output from running processes
- As a user, I want to kill processes that are stuck
