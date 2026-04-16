# Messages

## Purpose
Core AI message handling orchestrator that manages conversations, tool calls, subagent execution, and real-time streaming.

## Responsibilities
- Send and receive AI messages with streaming responses
- Manage conversation threads and history
- Build appropriate tool sets based on agent permissions
- Handle subagent execution within task contexts
- Manage user approval/rejection of tool calls before execution
- Stream real-time updates to connected clients

## Domain Rules
- Messages belong to a conversation thread with ordering
- Tool calls require user approval before execution (unless auto-approve is configured)
- Subagents run within a task context and report progress upstream
- Conversation history is preserved for context in subsequent messages
- Streaming responses are chunked for real-time UI updates

## User Stories
- As a user, I want to chat with an AI agent and get streaming responses
- As a user, I want to approve or reject tool calls before they execute
- As a user, I want to see the full conversation history with my agent
- As a user, I want my agent to delegate work to subagents when needed
