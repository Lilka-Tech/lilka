# System One in project hooks

System One runs only in **hook lifecycle** (not in the generative chat turn). Configure it per project under **Harness → Settings → System One (Hooks)**:

- Enable, provider, base URL, model, secret name, timeout, and `onProviderError` (`failOpen` / `failClosed`).
- API keys live in project **Secrets**; settings store the secret **name** only.

Each hook definition may optional include a **decision prelude** (1–N noul/choice/score questions) and a condition that **AND**s numeric gates (`conversation.*`, `tool.*`) with `decision.<questionId>.probability|choice|score`.

## Local regression (Laya)

```bash
~/.local/share/laya-playground/venv/bin/python scripts/laya-system-one/server.py \
  --model ~/.lmstudio/models/aac6fef/laya-typed-decisions-mlx \
  --port 1235
curl http://127.0.0.1:1235/health
bun run test:e2e -- --project=hooks hooks/system-one-hooks.e2e.test.ts
```

Tests skip automatically when the sidecar is not healthy.
