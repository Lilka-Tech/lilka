# User Profile

## Purpose
Manages user profile data providing a simple identity layer for the application.

## Responsibilities
- Read user profile information
- Update user profile fields
- Link profile data to the authenticated user identity

## Domain Rules
- Each authenticated user has exactly one profile
- Profile data is scoped to the user's Auth0 identity
- Profile updates are validated for format constraints

## User Stories
- As a user, I want to view my profile information
- As a user, I want to update my display name and avatar
