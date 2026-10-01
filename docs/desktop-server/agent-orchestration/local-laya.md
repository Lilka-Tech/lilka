# Local Laya decision runtime

Laya is a closed-choice decision model, not a chat model. In Lilka it belongs in
the System One decision slot; a generative model or ACP remains necessary when a
workflow needs declared generated content fields, such as text or code.

## Local layout

LM Studio may download the Hugging Face repository under its model directory,
but its local server does not recognize the custom `laya-mlx` architecture as an
OpenAI-compatible chat model. Lilka therefore keeps LM Studio as the artifact
manager and exposes the downloaded checkpoint through the local sidecar:

```text
LM Studio model directory -> laya-mlx Python runtime -> http://127.0.0.1:1235/v1/systemone -> Lilka decision backend
```

The default paths used on macOS are:

```text
checkpoint: ~/.lmstudio/models/aac6fef/laya-typed-decisions-mlx
runtime:    ~/.local/share/laya-playground/venv
endpoint:   http://127.0.0.1:1235/v1/systemone
```

LM Studio can flatten the `encoder/` and `tokenizer/` files while downloading.
If those directories are absent, restore the layout before starting the server:

```bash
cd ~/.lmstudio/models/aac6fef/laya-typed-decisions-mlx
mkdir -p encoder tokenizer
ln -sf ../config.json encoder/config.json
ln -sf ../tokenizer.json tokenizer/tokenizer.json
ln -sf ../tokenizer_config.json tokenizer/tokenizer_config.json
```

## Install and run

Create an isolated runtime once:

```bash
python3 -m venv ~/.local/share/laya-playground/venv
~/.local/share/laya-playground/venv/bin/pip install laya-mlx==0.1.0
```

Start the sidecar from the Lilka repository:

```bash
~/.local/share/laya-playground/venv/bin/python scripts/laya-system-one/server.py \
  --model ~/.lmstudio/models/aac6fef/laya-typed-decisions-mlx \
  --port 1235
```

Lilka does not install, start, stop, or own this runtime. It only consumes the
loopback endpoint when a model configuration selects Laya. Runtime installation
and testing belong to the user's standalone Laya playground.

Lilka registers the running sidecar in the ordinary catalogs as the custom local
provider `laya-local` (`http://127.0.0.1:1235/v1`) and model
`laya-typed-decisions`. Its output modalities identify the System One contract:
`decision:choice`. This placement keeps
provider/model discovery consistent while the cognitive runtime interprets the
non-generative output correctly.

Verify the process before opening Lilka:

```bash
curl http://127.0.0.1:1235/health
curl -X POST http://127.0.0.1:1235/v1/systemone \
  -H 'content-type: application/json' \
  --data '{"model":"laya-typed-decisions","state":"A deployment failed.","questions":{"action":{"type":"choice","instructions":"What next?","criteria":{"rollback":"Roll back the deployment","retry":"Retry it","investigate":"Inspect logs first"}}}}'
```

Run the versioned Lilka corpus before granting authority:

```bash
~/.local/share/laya-playground/venv/bin/python scripts/laya-system-one/qualify.py \
  --endpoint http://127.0.0.1:1235/v1/systemone \
  --output /tmp/laya-qualification.json
```

On application startup Lilka seeds `Laya (local MLX)`. Select that model in the agent's
System 1 engine slot. The shared Action Surface discovers authorized capabilities
progressively and offers bounded, materialized actions. Laya chooses an offered action;
it never supplies a tool name or arbitrary arguments. Score and Sim/Não are rejected
for action decisions, including persisted graphs containing those primitives.

System 1 can optionally use a separately configured generative model after choosing an
action whose declared content fields require generation. The generative model cannot
change the selected target or choose another action. Without that explicit configuration,
actions requiring generated fields remain unavailable. Discovery, generated fields and
execution are visible in the Action Surface inspector.

## Validation boundaries

A successful health check proves only that the checkpoint loaded. A complete
Lilka validation also needs a conversation trace containing
a real `/v1/systemone` provider exchange and Action Surface observation, choice, execution and result events. The sidecar rejects non-loopback
HTTP endpoints, and Lilka never sends the TypeSafe/Jev API key to Laya.


## Action Surface runtime checks

The existing real-checkpoint suites have been migrated to the production Action
Surface contract. Run the focused supported flows and the broader qualification
corpus with the sidecar already running:

```bash
bun test test/integration/server/lilka/messages/laya-action-surface.integration.test.ts \
  test/integration/server/lilka/messages/acp-action-surface-stdio.integration.test.ts
bun test test/integration/server/lilka/messages/laya-default-engine.integration.test.ts \
  test/integration/server/lilka/messages/laya-workspace-agent.integration.test.ts
```

On September 30, 2026, all five focused checks passed with actual Laya inference
for filesystem navigation/read, tool discovery, skill discovery/read and optional
generation delegation. The MCP check uses a spawned stdio process. The System 2
content producer uses an explicit SDK fixture because no local generative model
was running; its decisions are never substituted for Laya's decisions.

The broader 37-scenario corpus remains a qualification test, not a passing
acceptance claim. The latest full message-suite run passed 23 and failed 14 scenarios, including
Portuguese interpretation, nested filenames without an explicit path, metadata
selection and generic navigation. With the same two available choices, the local
checkpoint chose `blocked` for a Portuguese package.json request and `read` for
the English equivalent. These failures are retained and runnable. Budget
exhaustion now produces a visible message and a `step_limit` finish reason.
