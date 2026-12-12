# Vigil architecture

Vigil is one Node process with four layers:

```text
SDK / CLI / HTTP clients
        │
        ▼
HTTP API (src/server/app.ts)
        │
        ├── validation (src/core/validation.ts)
        ├── pricing (src/core/pricing.ts)
        ├── prompts (src/core/prompts.ts)
        ├── scorers (src/core/scorers.ts)
        ├── eval runner (src/core/evals.ts)
        └── analytics (src/core/analytics.ts + repository queries)
        │
        ▼
SQLite repository (src/storage/database.ts)
        │
        ▼
Dashboard (src/server/dashboard.ts, served by the same process)
```

## Data model

- `traces` stores the denormalized summary used by list and analytics queries:
  status, duration, token totals, cost, models, tags, and prompt reference.
- `spans` stores the full span tree. A trace summary is recomputed whenever
  spans are upserted, so late or out-of-order spans converge to the same
  totals.
- `trace_tags` is a join table for tag filtering/grouping; it contains the
  union of trace and span tags.
- `prompts` is append-only by `(name, version)`.
- `datasets` and `dataset_cases` store named eval inputs and expectations.
- `eval_runs` and `eval_results` store aggregate and per-case outcomes.
- `pricing_overrides` stores operator-supplied model prices. Bundled defaults
  live in code and are labeled as examples.

Indexes cover trace start/status/cost/duration, span trace/model/status,
tags, prompt versions, dataset cases, and eval runs/results.

## Ingestion

`POST /v1/ingest` accepts traces with nested spans and standalone spans in one
batch. Validation is explicit rather than schema-library based, which keeps
runtime dependencies at zero and produces field-specific errors. Ingestion is
transactional: a batch either lands completely or not at all. Span upserts are
idempotent by span id; moving a span to another trace recomputes both traces.

Cost is computed during span upsert when the caller supplies tokens but no
cost. Explicit caller cost wins, because gateways may know discounts or
cached-token pricing that Vigil cannot infer.

## Analytics

Trace filters are translated to indexed SQL predicates. Model and tag filters
use `EXISTS` subqueries to avoid duplicate trace rows. Percentiles use linear
interpolation over the filtered set. Grouping by model uses span latency;
grouping by day/tag uses trace duration. The daily series is derived from the
same filtered traces as the summary, so dashboard charts and KPI cards agree.

## Evaluation

An eval run resolves a dataset, optional prompt version, model, and scorer set.
Recorded mode reads outputs by case id, case key, or index. Live mode renders
the prompt with case input variables and calls an OpenAI-compatible chat
endpoint. Case-level scorers override run-level scorers; exact match is the
default.

Every case produces a result row even when generation fails. That keeps pass
rate denominators honest and makes missing recorded outputs visible instead of
silently shrinking the dataset.

Comparison aligns results by case id. A case improves when its score rises or
it flips fail → pass; it regresses when its score falls or it flips pass →
fail. The run-level regression flag is set when candidate pass rate is lower
than baseline pass rate.

## Security posture

- Binds to localhost by default.
- Optional single Bearer API key for all `/v1/*` routes.
- Request bodies are capped at 5 MB.
- Eval/judge API keys come from environment or request config and are not
  stored in run config.
- The dashboard escapes interpolated data and stores an operator-entered API
  key only in browser local storage.

This is a self-hosted team tool, not a multi-tenant security boundary. Put it
behind TLS and real identity controls before exposing it beyond a trusted
network.
