# Local Laya decision runtime

Laya is a closed-choice decision model, not a chat model. In Lilka it belongs in
the System One decision slot; a generative model or ACP remains necessary when a
workflow needs free-form text, code, or open tool arguments.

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
runtime:    ~/.lilka/runtimes/laya-mlx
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
python3 -m venv ~/.lilka/runtimes/laya-mlx
~/.lilka/runtimes/laya-mlx/bin/pip install laya-mlx==0.1.0
```

Start the sidecar from the Lilka repository:

```bash
~/.lilka/runtimes/laya-mlx/bin/python scripts/laya-system-one/server.py \
  --model ~/.lmstudio/models/aac6fef/laya-typed-decisions-mlx \
  --port 1235
```

For normal local testing, open **Console > Integrations > Laya**. The playground
builds the typed-decision payload from state, question, instructions, and
candidate fields, and includes ready-to-run routing and safety examples.

Runtime ownership is explicit: `external` means Lilka and its agents may share a
process started elsewhere but cannot stop it; `lilka` means the UI started the
child and may stop it; and `stopped` enables start when port `1235` is free. An
occupied non-Laya port is reported as unhealthy and is never replaced.

Playground runs are not persisted. They use the same loopback endpoint as agent
decisions without registering Laya as an LM Studio chat model.

Verify the process before opening Lilka:

```bash
curl http://127.0.0.1:1235/health
curl -X POST http://127.0.0.1:1235/v1/systemone \
  -H 'content-type: application/json' \
  --data '{"model":"laya-typed-decisions","state":"A deployment failed.","questions":{"action":{"type":"choice","instructions":"What next?","criteria":{"rollback":"Roll back the deployment","retry":"Retry it","investigate":"Inspect logs first"}}}}'
```

Run the versioned Lilka corpus before granting authority:

```bash
~/.lilka/runtimes/laya-mlx/bin/python scripts/laya-system-one/qualify.py \
  --endpoint http://127.0.0.1:1235/v1/systemone \
  --output /tmp/laya-qualification.json
```

On application startup Lilka seeds `Laya (local MLX)`. Select that model in the
agent controller and use a System One execution strategy. Lilka qualifies the
typed-decisions checkpoint for `tool_routing`, `tool_args_closed`, and
`subagent_routing`; memory, knowledge, and workflow decisions stay in
fallback/shadow because the current corpus found unsafe choices in those domains.
Laya confidence is normalized entropy rather than calibrated correctness
probability, so the runtime uses the measured domain allowlist, a Laya-specific
`0.1` confidence floor, and candidate revalidation instead of the generic `0.7`
confidence threshold. Qualification currently covers English and at most `20`
candidates per question; other languages or wider candidate sets fail closed to
the configured fallback. English qualification is conservative: the runtime must
recognize every alphabetic token in its inspectable English runtime vocabulary
and rejects non-ASCII letters. Unknown or ambiguous prompts therefore fall back
instead of borrowing authority from the English-only corpus.

## Validation boundaries

A successful health check proves only that the checkpoint loaded. A complete
Lilka validation also needs a conversation trace containing
`decision.completed` with `backend: "laya"`. The sidecar rejects non-loopback
HTTP endpoints, and Lilka never sends the TypeSafe/Jev API key to Laya.
