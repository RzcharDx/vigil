# Vigil API

Base URL for local development: `http://127.0.0.1:4318`.

If `VIGIL_API_KEY` is configured, send:

```http
Authorization: Bearer <key>
```

Errors use a uniform body:

```json
{
  "error": {
    "code": "validation_error",
    "message": "spans[0].name is required"
  }
}
```

## Ingestion

### `POST /v1/ingest`

```json
{
  "traces": [
    {
      "id": "trace_123",
      "name": "support-agent",
      "tags": ["prod"],
      "prompt": { "name": "support-answer", "version": 3 },
      "spans": [
        {
          "id": "span_123",
          "parentSpanId": null,
          "name": "llm.answer",
          "type": "llm",
          "model": "gpt-4o-mini",
          "provider": "openai",
          "input": { "question": "Refund window?" },
          "output": "30 days",
          "promptTokens": 420,
          "completionTokens": 38,
          "latencyMs": 812,
          "status": "ok"
        }
      ]
    }
  ],
  "spans": []
}
```

Returns `202` with accepted trace and span ids. Batches are limited to 1,000
traces/spans and 5 MB.

### `POST /v1/traces` and `POST /v1/spans`

Convenience endpoints accepting one object or an array.

## Traces and analytics

### `GET /v1/traces`

Query parameters:

- `from`, `to`: ISO timestamps.
- `model`, `status` (`ok`/`error`), `tag`.
- `minCostUsd`, `maxCostUsd`, `minLatencyMs`, `maxLatencyMs`.
- `q`: text search across trace/span names, models, input/output, and errors.
- `limit` (max 200), `offset`.

### `GET /v1/traces/:id`

Returns the trace summary plus ordered spans.

### `GET /v1/analytics?groupBy=model|day|tag`

Accepts the same filters as trace listing. Returns `summary`, `groups`, and a
daily `series`. Latency includes mean, p50, p95, p99, and max.

## Pricing

- `GET /v1/pricing` lists editable example defaults plus overrides.
- `PUT /v1/pricing/:model` with `{ provider, inputPerMillion,
  outputPerMillion }` stores an override in USD per 1M tokens.

## Prompts

- `POST /v1/prompts` with `{ name, template, metadata }` creates the next
  version.
- `GET /v1/prompts` lists prompt names and latest versions.
- `GET /v1/prompts/:name` lists versions.
- `GET /v1/prompts/:name/versions/:version` reads one version.
- `GET /v1/prompts/:name/diff?from=1&to=2` returns line-level diff data.
- `POST /v1/prompts/:name/render` with `{ version, variables, strict }`
  renders `{{variables}}`.

## Datasets

- `POST /v1/datasets` creates a dataset; duplicate names are rejected.
- `POST /v1/datasets/import` imports and replaces by name.
- `GET /v1/datasets` lists datasets.
- `GET /v1/datasets/:idOrName` reads a dataset with cases.
- `GET /v1/datasets/:idOrName/export` exports portable JSON.

Dataset case shape:

```json
{
  "key": "refund-window",
  "input": { "question": "How long do I have?", "context": "..." },
  "expected": "30 days",
  "metadata": { "source": "support" },
  "scorers": [{ "type": "contains" }]
}
```

## Evaluations

### `POST /v1/evals/runs`

Recorded mode:

```json
{
  "datasetName": "support-quality",
  "promptName": "support-answer",
  "promptVersion": 3,
  "model": "gpt-4o-mini",
  "mode": "recorded",
  "recordedOutputs": {
    "refund-window": {
      "output": "Refunds are available for 30 days.",
      "latencyMs": 640,
      "promptTokens": 620,
      "completionTokens": 42
    }
  },
  "scorers": [
    { "type": "contains" },
    { "type": "latency_budget", "maxMs": 2500 }
  ],
  "baselineRunId": "eval_..."
}
```

Live mode uses `VIGIL_EVAL_BASE_URL`, `VIGIL_EVAL_API_KEY`, and
`VIGIL_EVAL_MODEL` (request `model` overrides the env model). LLM-as-judge
uses `VIGIL_JUDGE_*`, falling back to the eval endpoint.

Scorer types: `exact_match`, `contains`, `regex`, `json`, `numeric`,
`latency_budget`, `cost_budget`, `llm_judge`.

### `GET /v1/evals/runs?datasetId=...`

Lists runs newest first.

### `GET /v1/evals/runs/:id`

Returns the run and per-case results.

### `GET /v1/evals/compare?baseline=...&candidate=...`

Returns pass-rate/score/cost deltas, a `regression` flag, and improved,
regressed, and unchanged cases. Runs must share a dataset.
