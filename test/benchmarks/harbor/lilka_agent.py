"""Harbor agent adapter for the production Lilka CLI harness (lilka-meta with progressive discovery)."""

from __future__ import annotations

import json
import os
import re
import shlex
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Mapping, Sequence

try:  # pragma: no cover - exercised when Harbor is installed
    from harbor.agents.base import BaseAgent as _HarborBaseAgent
    from harbor.models.agent.context import AgentContext as _HarborAgentContext

    HARBOR_AVAILABLE = True
except ImportError:  # pragma: no cover - stdlib fallback for standalone unit tests
    HARBOR_AVAILABLE = False

    @dataclass
    class _HarborAgentContext:  # type: ignore[no-redef]
        n_input_tokens: int | None = None
        n_cache_tokens: int | None = None
        n_output_tokens: int | None = None
        cost_usd: float | None = None
        metadata: dict[str, Any] = field(default_factory=dict)

    class _HarborBaseAgent:  # type: ignore[no-redef]
        def __init__(self, logs_dir: Path | str, model_name: str | None = None, **kwargs: Any) -> None:
            self.logs_dir = Path(logs_dir)
            self.model_name = model_name
            self.extra_kwargs = kwargs

        @staticmethod
        def name() -> str:
            return "base-agent"

        def version(self) -> str | None:
            return None


BaseAgent = _HarborBaseAgent
AgentContext = _HarborAgentContext

LILKA_ADAPTER_VERSION = "0.4.0"
OUTER_TIMEOUT_GRACE_SEC = 45
VALID_MODES: tuple[str, ...] = ("meta", "line")
TRACE_CONTAINER_PATH = "/logs/agent/lilka-trace.json"
NDJSON_CONTAINER_PATH = "/logs/agent/lilka-events.ndjson"
ATIF_FILENAME = "trajectory.json"
DEFAULT_CONTAINER_CWD = "/workspace"
DEFAULT_CONTAINER_SKILLS_DIR = "/opt/lilka-skills/lilka-meta"
DEFAULT_INSTALL_TEMPLATE = Path(__file__).resolve().parent / "install-lilka.sh.j2"
DEFAULT_CONFIG_PATH = Path(__file__).resolve().parent.parent / "config.yaml"

DEFAULT_PRICING_TABLE: dict[str, dict[str, float]] = {
    "claude-sonnet-4-5": {
        "input_per_1m": 3.00,
        "cache_read_per_1m": 0.30,
        "cache_write_per_1m": 3.75,
        "output_per_1m": 15.00,
    },
    "claude-opus-4-1": {
        "input_per_1m": 15.00,
        "cache_read_per_1m": 1.50,
        "cache_write_per_1m": 18.75,
        "output_per_1m": 75.00,
    },
    "claude-haiku-4-5": {
        "input_per_1m": 0.80,
        "cache_read_per_1m": 0.08,
        "cache_write_per_1m": 1.00,
        "output_per_1m": 4.00,
    },
    "deepseek-chat": {
        "input_per_1m": 0.27,
        "cache_read_per_1m": 0.07,
        "cache_write_per_1m": 0.27,
        "output_per_1m": 1.10,
    },
    "deepseek-reasoner": {
        "input_per_1m": 0.55,
        "cache_read_per_1m": 0.14,
        "cache_write_per_1m": 0.55,
        "output_per_1m": 2.19,
    },
    "gpt-5": {
        "input_per_1m": 1.25,
        "cache_read_per_1m": 0.125,
        "cache_write_per_1m": 1.25,
        "output_per_1m": 10.00,
    },
    "gpt-4.1": {
        "input_per_1m": 2.00,
        "cache_read_per_1m": 0.50,
        "cache_write_per_1m": 2.00,
        "output_per_1m": 8.00,
    },
    "o3": {
        "input_per_1m": 2.00,
        "cache_read_per_1m": 0.50,
        "cache_write_per_1m": 2.00,
        "output_per_1m": 8.00,
    },
}

PROVIDER_ENV_KEYS: dict[str, tuple[str, ...]] = {
    "anthropic": ("ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL"),
    "openai": ("OPENAI_API_KEY", "OPENAI_BASE_URL"),
    "deepseek": ("DEEPSEEK_API_KEY", "DEEPSEEK_BASE_URL"),
    "google": ("GOOGLE_GENERATIVE_AI_API_KEY", "GEMINI_API_KEY"),
    "openrouter": ("OPENROUTER_API_KEY", "OPENROUTER_BASE_URL"),
}


def load_pricing_table_from_yaml(config_path: Path | str = DEFAULT_CONFIG_PATH) -> dict[str, dict[str, float]]:
    """Loads per-model token pricing from test/benchmarks/config.yaml without requiring PyYAML."""
    path = Path(config_path)
    if not path.is_file():
        return {k: dict(v) for k, v in DEFAULT_PRICING_TABLE.items()}

    raw = path.read_text(encoding="utf-8")
    try:
        import yaml  # type: ignore[import-untyped]

        parsed = yaml.safe_load(raw) or {}
        models = parsed.get("models", {})
        if isinstance(models, dict) and models:
            table: dict[str, dict[str, float]] = {}
            for model_id, entry in models.items():
                if not isinstance(entry, dict):
                    continue
                table[str(model_id)] = {
                    "input_per_1m": float(entry.get("input_per_1m", 0.0)),
                    "cache_read_per_1m": float(entry.get("cache_read_per_1m", entry.get("input_per_1m", 0.0))),
                    "cache_write_per_1m": float(entry.get("cache_write_per_1m", entry.get("input_per_1m", 0.0))),
                    "output_per_1m": float(entry.get("output_per_1m", 0.0)),
                }
            if table:
                return table
    except ImportError:
        pass

    # Pure-stdlib line parser for the top-level `models:` block in config.yaml.
    table = {}
    in_models = False
    current_model: str | None = None
    for line in raw.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        indent = len(line) - len(line.lstrip(" "))
        if indent == 0:
            in_models = stripped == "models:"
            current_model = None
            continue
        if not in_models:
            continue
        if indent == 2 and stripped.endswith(":"):
            current_model = stripped[:-1].strip().strip("\"'")
            table[current_model] = {}
        elif indent == 4 and current_model is not None and ":" in stripped:
            key, value = stripped.split(":", 1)
            key = key.strip()
            value = value.strip().strip("\"'")
            if key in ("input_per_1m", "cache_read_per_1m", "cache_write_per_1m", "output_per_1m"):
                table[current_model][key] = float(value)

    normalized: dict[str, dict[str, float]] = {}
    for model_id, entry in table.items():
        if "input_per_1m" in entry and "output_per_1m" in entry:
            normalized[model_id] = {
                "input_per_1m": entry["input_per_1m"],
                "cache_read_per_1m": entry.get("cache_read_per_1m", entry["input_per_1m"]),
                "cache_write_per_1m": entry.get("cache_write_per_1m", entry["input_per_1m"]),
                "output_per_1m": entry["output_per_1m"],
            }
    return normalized or {k: dict(v) for k, v in DEFAULT_PRICING_TABLE.items()}


def infer_provider_from_model(model: str | None) -> str | None:
    """Infers provider name from a bare or prefixed model identifier."""
    if not model:
        return None
    normalized = model.strip()
    if "/" in normalized:
        return normalized.split("/", 1)[0].strip().lower() or None
    lower = normalized.lower()
    if lower.startswith("claude"):
        return "anthropic"
    if lower.startswith("deepseek"):
        return "deepseek"
    if lower.startswith(("gpt-", "o1", "o3", "o4")):
        return "openai"
    if lower.startswith("gemini"):
        return "google"
    return None


def split_provider_and_model(model_name: str | None, explicit_provider: str | None = None) -> tuple[str | None, str | None]:
    """Splits '<provider>/<model>' or combines explicit provider with bare model id."""
    if not model_name:
        return (explicit_provider.lower() if explicit_provider else None, None)
    cleaned = model_name.strip()
    if "/" in cleaned:
        prefix, bare = cleaned.split("/", 1)
        provider = (explicit_provider or prefix).strip().lower() or None
        return (provider, bare.strip() or None)
    provider = (explicit_provider or infer_provider_from_model(cleaned) or "").strip().lower() or None
    return (provider, cleaned)


def resolve_model_pricing(
    model_name: str | None,
    pricing: Mapping[str, Any] | None = None,
) -> dict[str, float]:
    """Resolves a single model pricing record from either a flat rate dict or model pricing table."""
    if pricing and "input_per_1m" in pricing and "output_per_1m" in pricing:
        input_rate = float(pricing["input_per_1m"])
        return {
            "input_per_1m": input_rate,
            "cache_read_per_1m": float(pricing.get("cache_read_per_1m", input_rate)),
            "cache_write_per_1m": float(pricing.get("cache_write_per_1m", input_rate)),
            "output_per_1m": float(pricing["output_per_1m"]),
        }

    table: Mapping[str, Any] = pricing if pricing is not None else DEFAULT_PRICING_TABLE
    if not model_name:
        return {"input_per_1m": 0.0, "cache_read_per_1m": 0.0, "cache_write_per_1m": 0.0, "output_per_1m": 0.0}

    _, bare_model = split_provider_and_model(model_name)
    candidates = [model_name]
    if bare_model and bare_model != model_name:
        candidates.append(bare_model)

    for candidate in candidates:
        entry = table.get(candidate)
        if isinstance(entry, Mapping):
            input_rate = float(entry.get("input_per_1m", 0.0))
            return {
                "input_per_1m": input_rate,
                "cache_read_per_1m": float(entry.get("cache_read_per_1m", input_rate)),
                "cache_write_per_1m": float(entry.get("cache_write_per_1m", input_rate)),
                "output_per_1m": float(entry.get("output_per_1m", 0.0)),
            }

    # Prefix match fallback (e.g., dated snapshots like claude-sonnet-4-5-20250929)
    if bare_model:
        for key, entry in table.items():
            if bare_model.startswith(str(key)) and isinstance(entry, Mapping):
                input_rate = float(entry.get("input_per_1m", 0.0))
                return {
                    "input_per_1m": input_rate,
                    "cache_read_per_1m": float(entry.get("cache_read_per_1m", input_rate)),
                    "cache_write_per_1m": float(entry.get("cache_write_per_1m", input_rate)),
                    "output_per_1m": float(entry.get("output_per_1m", 0.0)),
                }

    return {"input_per_1m": 0.0, "cache_read_per_1m": 0.0, "cache_write_per_1m": 0.0, "output_per_1m": 0.0}


def compute_effective_cost_usd(
    *,
    input_tokens: int,
    cached_input_tokens: int,
    output_tokens: int,
    reasoning_tokens: int = 0,
    cache_write_tokens: int = 0,
    pricing: Mapping[str, float],
) -> float:
    """Computes cache-aware USD cost aligned with test/benchmarks/analyze.ts."""
    safe_input = max(0, int(input_tokens))
    safe_cached = max(0, int(cached_input_tokens))
    safe_cache_write = max(0, int(cache_write_tokens))
    uncached_input = max(0, safe_input - safe_cached - safe_cache_write)
    billable_output = max(0, max(int(output_tokens), int(reasoning_tokens)))

    input_rate = float(pricing.get("input_per_1m", 0.0))
    cache_read_rate = float(pricing.get("cache_read_per_1m", input_rate))
    cache_write_rate = float(pricing.get("cache_write_per_1m", input_rate))
    output_rate = float(pricing.get("output_per_1m", 0.0))

    usd = (
        (uncached_input * input_rate)
        + (safe_cached * cache_read_rate)
        + (safe_cache_write * cache_write_rate)
        + (billable_output * output_rate)
    ) / 1_000_000.0
    return round(usd, 6)


def _safe_int(value: Any, default: int = 0) -> int:
    if isinstance(value, bool):
        return default
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _build_atif_steps(
    trace_dict: Mapping[str, Any],
    model_label: str,
    model_pricing: Mapping[str, float],
) -> list[dict[str, Any]]:
    """Converts canonical Lilka trace modelCalls/events into ATIF step entries."""
    steps: list[dict[str, Any]] = []
    model_calls = trace_dict.get("modelCalls")
    if isinstance(model_calls, list) and model_calls:
        for index, call in enumerate(model_calls, start=1):
            if not isinstance(call, Mapping):
                continue
            usage = call.get("usage") if isinstance(call.get("usage"), Mapping) else {}
            in_tok = _safe_int(usage.get("inputTokens", call.get("inputTokens", 0)))
            cached_tok = _safe_int(usage.get("cachedInputTokens", call.get("cachedInputTokens", 0)))
            cache_write_tok = _safe_int(usage.get("cacheWriteTokens", call.get("cacheWriteTokens", 0)))
            out_tok = _safe_int(usage.get("outputTokens", call.get("outputTokens", 0)))
            reasoning_tok = _safe_int(usage.get("reasoningTokens", call.get("reasoningTokens", 0)))
            step_cost = compute_effective_cost_usd(
                input_tokens=in_tok,
                cached_input_tokens=cached_tok,
                output_tokens=out_tok,
                reasoning_tokens=reasoning_tok,
                cache_write_tokens=cache_write_tok,
                pricing=model_pricing,
            )
            step: dict[str, Any] = {
                "step_id": index,
                "timestamp": call.get("completedAt") or call.get("startedAt") or trace_dict.get("completedAt"),
                "source": "agent",
                "model_name": call.get("model") or model_label,
                "message": str(call.get("text") or call.get("message") or ""),
                "metrics": {
                    "prompt_tokens": in_tok,
                    "completion_tokens": max(out_tok, reasoning_tok),
                    "cached_tokens": cached_tok,
                    "cost_usd": step_cost,
                },
            }
            if isinstance(call.get("toolCalls"), list) and call["toolCalls"]:
                step["tool_calls"] = call["toolCalls"]
            if isinstance(call.get("observations"), list) and call["observations"]:
                step["observation"] = {"results": call["observations"]}
            steps.append(step)

    if not steps:
        summary = trace_dict.get("summary") if isinstance(trace_dict.get("summary"), Mapping) else {}
        in_tok = _safe_int(summary.get("inputTokens", 0))
        cached_tok = _safe_int(summary.get("cachedInputTokens", 0))
        cache_write_tok = _safe_int(summary.get("cacheWriteTokens", 0))
        out_tok = _safe_int(summary.get("outputTokens", 0))
        reasoning_tok = _safe_int(summary.get("reasoningTokens", 0))
        total_cost = compute_effective_cost_usd(
            input_tokens=in_tok,
            cached_input_tokens=cached_tok,
            output_tokens=out_tok,
            reasoning_tokens=reasoning_tok,
            cache_write_tokens=cache_write_tok,
            pricing=model_pricing,
        )
        steps.append(
            {
                "step_id": 1,
                "timestamp": trace_dict.get("completedAt") or trace_dict.get("startedAt"),
                "source": "agent",
                "model_name": model_label,
                "message": str(trace_dict.get("finalText") or ""),
                "metrics": {
                    "prompt_tokens": in_tok,
                    "completion_tokens": max(out_tok, reasoning_tok),
                    "cached_tokens": cached_tok,
                    "cost_usd": total_cost,
                },
            }
        )
    return steps


def parse_trace_to_harbor_metrics(
    trace_dict: Mapping[str, Any],
    pricing: Mapping[str, Any] | None = None,
    *,
    mode: str = "meta",
) -> dict[str, Any]:
    """Converts a canonical `lilka run --trace-out` JSON object into Harbor AgentContext metrics, ATIF trajectory, and lilka_meta."""
    summary = trace_dict.get("summary") if isinstance(trace_dict.get("summary"), Mapping) else {}
    self_authoring = trace_dict.get("selfAuthoring") if isinstance(trace_dict.get("selfAuthoring"), Mapping) else {}
    diagnostics = trace_dict.get("diagnostics") if isinstance(trace_dict.get("diagnostics"), Mapping) else {}
    child_traces = trace_dict.get("childTraces") if isinstance(trace_dict.get("childTraces"), list) else []

    provider = str(trace_dict.get("provider") or "")
    model = str(trace_dict.get("model") or "")
    model_label = f"{provider}/{model}" if provider and model else (model or provider or "unknown")
    model_pricing = resolve_model_pricing(model_label, pricing)

    input_tokens = _safe_int(summary.get("inputTokens", 0))
    cached_input_tokens = _safe_int(summary.get("cachedInputTokens", 0))
    cache_write_tokens = _safe_int(summary.get("cacheWriteTokens", 0))
    output_tokens = _safe_int(summary.get("outputTokens", 0))
    reasoning_tokens = _safe_int(summary.get("reasoningTokens", 0))
    first_turn_input_tokens = _safe_int(summary.get("firstTurnInputTokens", 0))
    model_call_count = _safe_int(summary.get("modelCallCount", 0))
    tool_call_count = _safe_int(summary.get("toolCallCount", 0))
    tool_error_count = _safe_int(summary.get("toolErrorCount", 0))
    hook_mutations = _safe_int(summary.get("hookMutationCount", 0))
    duration_ms = _safe_int(summary.get("durationMs", trace_dict.get("durationMs", 0)))

    billable_output_tokens = max(output_tokens, reasoning_tokens)
    cost_usd = compute_effective_cost_usd(
        input_tokens=input_tokens,
        cached_input_tokens=cached_input_tokens,
        output_tokens=output_tokens,
        reasoning_tokens=reasoning_tokens,
        cache_write_tokens=cache_write_tokens,
        pricing=model_pricing,
    )

    created_raw = self_authoring.get("created") if isinstance(self_authoring.get("created"), list) else []
    modified_raw = self_authoring.get("modified") if isinstance(self_authoring.get("modified"), list) else []
    invoked_tools = [str(item) for item in (self_authoring.get("invokedCreatedTools") or []) if item]
    triggered_hooks = [str(item) for item in (self_authoring.get("triggeredCreatedHooks") or []) if item]

    created_paths = [str(item.get("path")) for item in created_raw if isinstance(item, Mapping) and item.get("path")]
    modified_paths = [str(item.get("path")) for item in modified_raw if isinstance(item, Mapping) and item.get("path")]

    artifacts_created = len(created_raw)
    artifacts_modified = len(modified_raw)
    artifacts_invoked = len(set(invoked_tools)) + len(set(triggered_hooks))
    artifact_utilization_rate = round(artifacts_invoked / artifacts_created, 4) if artifacts_created > 0 else 0.0
    child_trace_count = len(child_traces)
    diagnostics_meta: dict[str, Any] = {
        "boot_and_teardown_ms": _safe_int(diagnostics.get("bootAndTeardownMs", 0)),
        "llm_wait_ms": _safe_int(diagnostics.get("llmWaitMs", 0)),
        "tool_exec_ms": _safe_int(diagnostics.get("toolExecMs", 0)),
        "retry_count": _safe_int(diagnostics.get("retryCount", 0)),
        "rework_count": _safe_int(diagnostics.get("reworkCount", 0)),
        "tool_errors_by_category": dict(diagnostics.get("toolErrorsByCategory", {}))
        if isinstance(diagnostics.get("toolErrorsByCategory"), Mapping)
        else {},
    }

    lilka_meta: dict[str, Any] = {
        "mode": mode,
        "kind": str(trace_dict.get("kind") or "chat"),
        "status": str(trace_dict.get("status") or "failed"),
        "exit_code": _safe_int(trace_dict.get("exitCode", 1), default=1),
        "artifacts_created": artifacts_created,
        "artifacts_modified": artifacts_modified,
        "artifacts_invoked": artifacts_invoked,
        "artifact_utilization_rate": artifact_utilization_rate,
        "created_paths": created_paths,
        "modified_paths": modified_paths,
        "invoked_created_tools": invoked_tools,
        "triggered_created_hooks": triggered_hooks,
        "first_turn_input_tokens": first_turn_input_tokens,
        "hook_mutations": hook_mutations,
        "model_call_count": model_call_count,
        "tool_call_count": tool_call_count,
        "tool_error_count": tool_error_count,
        "duration_ms": duration_ms,
        "child_trace_count": child_trace_count,
        "diagnostics": diagnostics_meta,
    }

    steps = _build_atif_steps(trace_dict, model_label, model_pricing)
    session_id = str(
        trace_dict.get("traceId")
        or trace_dict.get("conversationId")
        or trace_dict.get("taskId")
        or f"lilka-{mode}"
    )

    trajectory: dict[str, Any] = {
        "schema_version": "ATIF-v1.4",
        "session_id": session_id,
        "agent": {
            "name": f"lilka-{mode}",
            "version": LILKA_ADAPTER_VERSION,
            "model_name": model_label,
            "extra": {
                "schema_version": _safe_int(trace_dict.get("schemaVersion", 1), default=1),
                "cwd": trace_dict.get("cwd"),
                "project_id": trace_dict.get("projectId"),
                "agent_id": trace_dict.get("agentId"),
                "conversation_id": trace_dict.get("conversationId"),
                "task_id": trace_dict.get("taskId"),
                "started_at": trace_dict.get("startedAt"),
                "completed_at": trace_dict.get("completedAt"),
                "error": trace_dict.get("error"),
                "lilka_meta": lilka_meta,
            },
        },
        "steps": steps,
        "final_metrics": {
            "total_prompt_tokens": input_tokens,
            "total_completion_tokens": billable_output_tokens,
            "total_cached_tokens": cached_input_tokens,
            "total_cost_usd": cost_usd,
            "total_steps": len(steps),
            "duration_ms": duration_ms,
            "extra": {
                "first_turn_input_tokens": first_turn_input_tokens,
                "model_call_count": model_call_count,
                "tool_call_count": tool_call_count,
                "tool_error_count": tool_error_count,
                "hook_mutations": hook_mutations,
                "artifacts_created": artifacts_created,
                "artifacts_invoked": artifacts_invoked,
                "child_trace_count": child_trace_count,
                "retry_count": diagnostics_meta["retry_count"],
                "rework_count": diagnostics_meta["rework_count"],
                "diagnostics": diagnostics_meta,
            },
        },
    }

    agent_context_fields = {
        "n_input_tokens": input_tokens,
        "n_cache_tokens": cached_input_tokens,
        "n_output_tokens": billable_output_tokens,
        "cost_usd": cost_usd,
    }

    return {
        **agent_context_fields,
        "agent_context": agent_context_fields,
        "trajectory": trajectory,
        "lilka_meta": lilka_meta,
    }


def render_install_script(
    template_path: Path | str = DEFAULT_INSTALL_TEMPLATE,
    variables: Mapping[str, str] | None = None,
) -> str:
    """Renders install-lilka.sh.j2 using Jinja2 when available or a lightweight stdlib fallback."""
    template_text = Path(template_path).read_text(encoding="utf-8")
    context = dict(variables or {})
    try:
        import jinja2  # type: ignore[import-untyped]

        return jinja2.Template(template_text).render(**context)
    except ImportError:
        pattern = re.compile(r"\{\{\s*([a-zA-Z0-9_]+)\s*\|\s*default\('([^']*)'\)\s*\}\}")

        def _replace(match: re.Match[str]) -> str:
            var_name, default_val = match.group(1), match.group(2)
            return str(context.get(var_name, default_val))

        return pattern.sub(_replace, template_text)


class LilkaAgent(BaseAgent):
    """Harbor adapter for executing production Lilka CLI (lilkagent as `lilka-meta` with progressive discovery)."""

    def __init__(
        self,
        logs_dir: Path | str,
        model_name: str | None = None,
        *,
        mode: str = "meta",
        provider: str | None = None,
        base_url: str | None = None,
        unrestricted_fs: bool = False,
        timeout_sec: int = 900,
        skills_dir: str | Path | None = None,
        line_name: str | None = None,
        cwd: str = "/workspace",
        data_dir: str = "/opt/lilka-data",
        agents_home: str = "/opt/lilka-agents",
        no_hooks: bool = True,
        trace_out: str = TRACE_CONTAINER_PATH,
        pricing_table: Mapping[str, Mapping[str, float]] | None = None,
        install_template_path: Path | str | None = None,
        install_vars: Mapping[str, str] | None = None,
        lilka_tarball_path: str | Path | None = None,
        **kwargs: Any,
    ) -> None:
        if mode not in VALID_MODES:
            raise ValueError(f"Unsupported LilkaAgent mode '{mode}'. Expected one of: {', '.join(VALID_MODES)}")
        if mode == "line" and not (line_name and line_name.strip()):
            raise ValueError("LilkaAgent mode='line' requires a non-empty line_name.")

        super().__init__(logs_dir=Path(logs_dir), model_name=model_name, **kwargs)
        self.logs_dir = Path(logs_dir)
        self.mode = mode
        self.provider, self.bare_model = split_provider_and_model(model_name, explicit_provider=provider)
        self.base_url = base_url
        self.unrestricted_fs = bool(unrestricted_fs)
        self.timeout_sec = int(timeout_sec)
        self.skills_dir = str(skills_dir) if skills_dir is not None else None
        self.line_name = line_name.strip() if line_name else None
        self.cwd = cwd
        self.data_dir = data_dir
        self.agents_home = agents_home
        self.no_hooks = bool(no_hooks)
        self.trace_out = trace_out
        self.pricing_table = dict(pricing_table) if pricing_table is not None else load_pricing_table_from_yaml()
        self.install_template_path = Path(install_template_path) if install_template_path else DEFAULT_INSTALL_TEMPLATE
        self.install_vars = dict(install_vars or {})
        self.lilka_tarball_path = str(lilka_tarball_path) if lilka_tarball_path else self.install_vars.get("lilka_tarball_path")

    @staticmethod
    def name() -> str:
        return "lilka"

    def version(self) -> str | None:
        return LILKA_ADAPTER_VERSION

    @property
    def harness_name(self) -> str:
        return f"lilka-{self.mode}"

    def build_env(self, extra_env: Mapping[str, str] | None = None) -> dict[str, str]:
        """Builds deterministic environment variables forwarded into container execution."""
        env: dict[str, str] = {
            "SHELL": "/bin/bash",
            "LILKA_DISABLE_BACKGROUND_MODEL_SYNC": "true",
            "LILKA_DISABLE_DEFAULT_HOOKS": "true" if self.no_hooks else "false",
            "LILKA_DATA_DIR": self.data_dir,
            "LILKA_AGENTS_HOME": self.agents_home,
        }
        provider_keys = PROVIDER_ENV_KEYS.get(self.provider or "", ())
        for key in (
            *provider_keys,
            "ANTHROPIC_API_KEY",
            "OPENAI_API_KEY",
            "DEEPSEEK_API_KEY",
            "OPENROUTER_API_KEY",
            "GOOGLE_GENERATIVE_AI_API_KEY",
            "GEMINI_API_KEY",
            "GOOGLE_API_KEY",
        ):
            value = os.environ.get(key)
            if value:
                env[key] = value
        google_key = env.get("GOOGLE_GENERATIVE_AI_API_KEY") or env.get("GEMINI_API_KEY") or env.get("GOOGLE_API_KEY")
        if google_key:
            env.setdefault("GOOGLE_GENERATIVE_AI_API_KEY", google_key)
            env.setdefault("GEMINI_API_KEY", google_key)
        if self.base_url and self.provider:
            base_url_key = {
                "anthropic": "ANTHROPIC_BASE_URL",
                "openai": "OPENAI_BASE_URL",
                "deepseek": "DEEPSEEK_BASE_URL",
                "openrouter": "OPENROUTER_BASE_URL",
            }.get(self.provider)
            if base_url_key:
                env[base_url_key] = self.base_url
        if extra_env:
            env.update(extra_env)
        return env

    def build_run_command(
        self,
        instruction: str,
        *,
        cwd: str | None = None,
        trace_out: str | None = None,
    ) -> list[str]:
        """Constructs the exact `lilka run` argv list for the configured mode and flags."""
        argv: list[str] = [
            "lilka",
            "run",
            "--cwd",
            cwd or self.cwd,
        ]
        if self.provider:
            argv.extend(["--provider", self.provider])
        if self.bare_model:
            argv.extend(["--model", self.bare_model])
        if self.base_url:
            argv.extend(["--base-url", self.base_url])
        if self.no_hooks:
            argv.append("--no-hooks")
        argv.extend(["--output", "ndjson"])
        argv.extend(["--trace-out", trace_out or self.trace_out])
        if self.timeout_sec > 0:
            argv.extend(["--timeout", str(int(self.timeout_sec * 1000))])
        if self.mode == "meta" and self.skills_dir:
            argv.extend(["--skills-dir", self.skills_dir])
        if self.mode == "line" and self.line_name:
            argv.extend(["--line", self.line_name])
        if self.unrestricted_fs:
            argv.append("--unrestricted-fs")
        argv.extend(["--prompt", instruction])
        return argv

    def build_shell_command(
        self,
        instruction: str,
        *,
        cwd: str | None = None,
        trace_out: str | None = None,
        ndjson_log: str = NDJSON_CONTAINER_PATH,
    ) -> str:
        """Formats the shell command executed inside a Harbor container."""
        requested_cwd = cwd or self.cwd
        trace_target = trace_out or self.trace_out
        mkdir_targets = shlex.join(["mkdir", "-p", str(Path(trace_target).parent), str(Path(ndjson_log).parent)])
        if requested_cwd == DEFAULT_CONTAINER_CWD:
            # Terminal-Bench 2.0 containers use /app (or /testbed for SWE-bench) instead of /workspace.
            # Resolve /workspace if present, otherwise use the container's native WORKDIR (pwd).
            placeholder = "__LILKA_CONTAINER_CWD__"
            argv = self.build_run_command(instruction, cwd=placeholder, trace_out=trace_out)
            run_cmd = shlex.join(argv).replace(placeholder, '"$LILKA_CWD"')
            resolve_cwd = f'LILKA_CWD="$(if [ -d {shlex.quote(requested_cwd)} ]; then printf %s {shlex.quote(requested_cwd)}; else pwd; fi)" && cd "$LILKA_CWD"'
            return f"{resolve_cwd} && {mkdir_targets} && {run_cmd} > {shlex.quote(ndjson_log)}"
        argv = self.build_run_command(instruction, cwd=requested_cwd, trace_out=trace_out)
        run_cmd = shlex.join(argv)
        return f"{mkdir_targets} && {run_cmd} > {shlex.quote(ndjson_log)}"

    async def setup(self, environment: Any) -> None:
        """Installs Lilka CLI inside the container and uploads local tarball/skills when provided."""
        render_vars = dict(self.install_vars)
        tarball = self.lilka_tarball_path or render_vars.get("lilka_tarball_path")
        if tarball:
            local_tarball = Path(tarball)
            if local_tarball.is_file() and hasattr(environment, "upload_file"):
                # Auto-match container architecture when a sibling arch tarball exists on disk.
                alt_arch = "x64" if local_tarball.name.endswith("-arm64.tar.gz") else "arm64" if local_tarball.name.endswith("-x64.tar.gz") else None
                sibling = local_tarball.with_name(f"lilka-cli-linux-{alt_arch}.tar.gz") if alt_arch else None
                if sibling and sibling.is_file():
                    arch_probe = await environment.exec(command="uname -m", timeout_sec=30)
                    machine = (getattr(arch_probe, "stdout", "") or "").strip()
                    target_arch = "x64" if machine in ("x86_64", "amd64") else "arm64" if machine in ("aarch64", "arm64") else None
                    if target_arch == alt_arch:
                        local_tarball = sibling
                container_tarball = "/tmp/lilka-cli-upload.tar.gz"
                await environment.upload_file(local_tarball, container_tarball)
                render_vars["lilka_tarball_path"] = container_tarball
            else:
                render_vars["lilka_tarball_path"] = str(tarball)

        script = render_install_script(self.install_template_path, render_vars)
        result = await environment.exec(
            command=f"bash -lc {shlex.quote(script)}",
            env=self.build_env(),
            timeout_sec=max(300, self.timeout_sec),
        )
        return_code = getattr(result, "return_code", getattr(result, "returncode", 0))
        if return_code != 0:
            stderr = getattr(result, "stderr", "") or ""
            stdout = getattr(result, "stdout", "") or ""
            detail = "\n".join(part for part in (stderr.strip(), stdout.strip()) if part) or "no output"
            raise RuntimeError(f"Lilka setup failed with exit code {return_code}: {detail}")

        if self.mode == "meta" and self.skills_dir:
            local_skill_dir = Path(self.skills_dir)
            if local_skill_dir.is_dir() and hasattr(environment, "upload_dir"):
                await environment.upload_dir(local_skill_dir, DEFAULT_CONTAINER_SKILLS_DIR)
                self.skills_dir = DEFAULT_CONTAINER_SKILLS_DIR

    async def _load_trace_from_environment(self, environment: Any, trace_path: str) -> dict[str, Any]:
        """Retrieves the canonical trace JSON produced by `lilka run --trace-out`."""
        self.logs_dir.mkdir(parents=True, exist_ok=True)
        local_trace = self.logs_dir / Path(trace_path).name

        if hasattr(environment, "download_file"):
            try:
                await environment.download_file(trace_path, local_trace)
                if local_trace.is_file():
                    return json.loads(local_trace.read_text(encoding="utf-8"))
            except Exception:
                pass

        if local_trace.is_file():
            return json.loads(local_trace.read_text(encoding="utf-8"))

        cat_result = await environment.exec(command=f"cat {shlex.quote(trace_path)}", timeout_sec=30)
        cat_rc = getattr(cat_result, "return_code", getattr(cat_result, "returncode", 1))
        cat_stdout = getattr(cat_result, "stdout", "") or ""
        if cat_rc == 0 and cat_stdout.strip():
            local_trace.write_text(cat_stdout, encoding="utf-8")
            return json.loads(cat_stdout)

        return {}

    async def run(self, instruction: str, environment: Any, context: AgentContext) -> None:
        """Executes Lilka CLI inside the Harbor environment and populates AgentContext + ATIF trajectory."""
        self.logs_dir.mkdir(parents=True, exist_ok=True)
        started_at = datetime.now(timezone.utc).isoformat()
        shell_command = self.build_shell_command(instruction)

        outer_timeout_sec = self.timeout_sec + OUTER_TIMEOUT_GRACE_SEC if self.timeout_sec > 0 else None
        exec_cwd = None if self.cwd == DEFAULT_CONTAINER_CWD else self.cwd
        exec_result = await environment.exec(
            command=shell_command,
            cwd=exec_cwd,
            env=self.build_env(),
            timeout_sec=outer_timeout_sec,
        )
        completed_at = datetime.now(timezone.utc).isoformat()
        exit_code = _safe_int(getattr(exec_result, "return_code", getattr(exec_result, "returncode", 1)), default=1)

        trace_dict = await self._load_trace_from_environment(environment, self.trace_out)
        if not trace_dict:
            trace_dict = {
                "schemaVersion": 1,
                "kind": "line" if self.mode == "line" else "chat",
                "status": "completed" if exit_code == 0 else "failed",
                "exitCode": exit_code,
                "startedAt": started_at,
                "completedAt": completed_at,
                "durationMs": 0,
                "provider": self.provider or "",
                "model": self.bare_model or "",
                "cwd": self.cwd,
                "finalText": str(getattr(exec_result, "stdout", "") or ""),
                "error": str(getattr(exec_result, "stderr", "") or "") or None,
                "summary": {
                    "inputTokens": 0,
                    "cachedInputTokens": 0,
                    "outputTokens": 0,
                    "reasoningTokens": 0,
                    "totalTokens": 0,
                    "firstTurnInputTokens": 0,
                    "modelCallCount": 0,
                    "toolCallCount": 0,
                    "toolErrorCount": 0,
                    "hookMutationCount": 0,
                    "durationMs": 0,
                },
                "selfAuthoring": {
                    "created": [],
                    "modified": [],
                    "invokedCreatedTools": [],
                    "triggeredCreatedHooks": [],
                },
                "execution": {},
                "modelCalls": [],
                "events": [],
            }

        metrics = parse_trace_to_harbor_metrics(trace_dict, self.pricing_table, mode=self.mode)
        context.n_input_tokens = metrics["n_input_tokens"]
        context.n_cache_tokens = metrics["n_cache_tokens"]
        context.n_output_tokens = metrics["n_output_tokens"]
        context.cost_usd = metrics["cost_usd"]
        if hasattr(context, "metadata"):
            existing_meta = getattr(context, "metadata", None)
            meta_dict = dict(existing_meta) if isinstance(existing_meta, Mapping) else {}
            meta_dict["lilka_meta"] = metrics["lilka_meta"]
            context.metadata = meta_dict

        atif_path = self.logs_dir / ATIF_FILENAME
        atif_path.write_text(json.dumps(metrics["trajectory"], indent=2) + "\n", encoding="utf-8")


def parse_trace_file(trace_path: Path | str, pricing: Mapping[str, Any] | None = None, *, mode: str = "meta") -> dict[str, Any]:
    """Convenience helper to parse a `--trace-out` JSON file directly from disk."""
    data = json.loads(Path(trace_path).read_text(encoding="utf-8"))
    return parse_trace_to_harbor_metrics(data, pricing=pricing, mode=mode)


__all__ = [
    "ATIF_FILENAME",
    "AgentContext",
    "BaseAgent",
    "DEFAULT_CONFIG_PATH",
    "DEFAULT_CONTAINER_SKILLS_DIR",
    "DEFAULT_INSTALL_TEMPLATE",
    "DEFAULT_PRICING_TABLE",
    "HARBOR_AVAILABLE",
    "LILKA_ADAPTER_VERSION",
    "LilkaAgent",
    "NDJSON_CONTAINER_PATH",
    "OUTER_TIMEOUT_GRACE_SEC",
    "TRACE_CONTAINER_PATH",
    "VALID_MODES",
    "compute_effective_cost_usd",
    "infer_provider_from_model",
    "load_pricing_table_from_yaml",
    "parse_trace_file",
    "parse_trace_to_harbor_metrics",
    "render_install_script",
    "resolve_model_pricing",
    "split_provider_and_model",
]
