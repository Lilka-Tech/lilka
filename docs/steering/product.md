# Product: Lilka

Lilka is an AI agent orchestration platform. It lets users create, configure, and run AI agents and multi-agent workflows ("agencies") through a web UI.

Core concepts:
- **Agents**: Individual AI agents backed by configurable LLM providers/models
- **Agencies**: Multi-agent workflows composed of steps, tasks, and triggers
- **Skills**: Reusable prompt templates and tool configurations that agents can use
- **Tools & MCP**: Built-in tools and Model Context Protocol integrations for agent capabilities
- **Marketplace**: A separate service for publishing and discovering shared agent packages
- **Commands**: User-defined actions that agents can execute
- **Triggers**: Event-based automation that kicks off agent workflows

The platform supports 10+ LLM providers (OpenAI, Anthropic, Google, Groq, Mistral, Cohere, Replicate, Together AI, Ollama, OpenRouter, HuggingFace) via the Vercel AI SDK.

Data is persisted locally in SQLite at `~/.lilka/lilka.db`.
