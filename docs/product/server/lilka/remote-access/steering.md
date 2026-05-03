# Remote Access

## Purpose
Enables secure mobile access to the Lilka workspace via pairing challenges and relay-based sessions.

## Responsibilities
- Create time-limited pairing challenges with 6-digit codes
- Claim challenges from mobile devices to establish sessions
- Manage active remote sessions (list, revoke, expire)
- Enforce an allowlist of mobile-safe tRPC procedures
- Disconnect relay and revoke all active sessions

## Domain Rules
- Pairing challenges expire after 5 minutes
- Sessions expire after 12 hours
- Only allowlisted tRPC procedures are accessible from mobile
- A challenge can only be claimed once
- Revoking a session is immediate and irreversible

## User Stories
- As a user, I want to pair my mobile device with my workspace using a 6-digit code
- As a user, I want to see and revoke active mobile sessions
- As a user, I want to disconnect the relay and revoke all sessions at once
