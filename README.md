# Vigil

**See every LLM call. Prove every improvement.**

Vigil is a self-hosted LLM observability and evaluation platform in
TypeScript (Node 22.13+, zero runtime dependencies). It records traces and
spans from agents and LLM applications, computes token cost and latency
analytics, versions prompts, and runs repeatable evaluations against recorded
outputs or an OpenAI-compatible endpoint.

It is built for the loop that matters after an LLM feature ships:

1. **Observe** — what did the agent actually do, which model/tool was slow or
   expensive, and where did it fail?
2. **Change** — revise a prompt or model with the old version still available.
3. **Prove** — rerun the same dataset, compare pass rate and cost, and catch
   regressions before users do.

> Status: complete local-first implementation with ingestion API, SQLite
> storage, analytics, prompt versioning, evaluation, TypeScript SDK, CLI, and
> dashboard. The test suite mocks every external LLM call; no API key is
> needed for the quickstart.

## Quickstart

```bash
npm install
npm run seed
npm start
```

Open <http://127.0.0.1:4318>. The seed creates about a week of realistic
agent/RAG traces, prompt versions, a support-quality dataset, and two recorded
eval runs that can be compared in the dashboard.

To install the CLI from the repo after building:

```bash
npm run build
npm install -g .
vigil serve
```

## What you get

### Traces and spans

- OpenTelemetry-inspired trace → span model.
- Span types: `llm`, `tool`, `retrieval`, `chain`, and `custom`.
- Parent/child span trees for agent runs, RAG pipelines, and tool calls.
- Model, provider, JSON input/output, prompt/completion tokens, computed cost,
  latency, status, error, tags, metadata, and prompt name/version.
- Batch ingestion with validation and clear `400` errors.
- Optional Bearer API-key auth; open by default for local development.

### Analytics

- Filter traces by time, model, status, tag, cost, latency, and text search.
- Overview totals for traces, spans, errors, tokens, and cost.
- Mean and p50/p95/p99 latency.
- Grouping by model, day, or tag, plus a daily time series for charts.

### Cost engine

Vigil computes span cost at ingest from prompt/completion tokens. It includes
editable example defaults for OpenAI, Anthropic, DeepSeek, Qwen, GLM, and Kimi
model families, matches dated model snapshots such as
`gpt-4o-2024-08-06`, and supports stored or environment-based overrides.

> The bundled prices are examples to make the demo useful, not a claim about
> current provider pricing. Verify provider prices and override them with
> `PUT /v1/pricing/:model` or `VIGIL_PRICING_JSON`.

### Prompt management

- Immutable, monotonically versioned prompt templates.
- `{{variables}}`, including nested paths such as `{{user.name}}`.
- Render endpoint with strict missing-variable errors.
- Line diff between any two versions.
- Traces and eval runs can reference prompt name + version.

### Evaluation

- Named datasets with JSON import/export.
- Recorded-output mode for deterministic, offline regression tests.
- Live mode through any OpenAI-compatible chat endpoint configured by env.
- Scorers: exact match, contains, regex, JSON structure, numeric tolerance,
  latency budget, cost budget, and LLM-as-judge.
- Per-case scores and reasons, pass rate, mean score, cost, and latency.
- Run comparison with improved/regressed/unchanged cases and a regression flag
  when pass rate drops.

### Dashboard

The server hosts a dependency-free dark dashboard with:

- Overview KPIs and inline-SVG cost/latency/error charts.
- Model breakdown.
- Filterable trace list.
- Trace waterfall with span timing bars and JSON inspection.
- Prompt versions and diff view.
- Datasets, eval runs, and run comparison.

## Architecture

```text
SDK / CLI / your app
        │  POST /v1/ingest
        ▼
┌────────────────────────────── Vigil server ──────────────────────────────┐
│ HTTP API (node:http)                                                     │
│   ├─ validation + optional Bearer auth                                   │
│   ├─ cost engine (example defaults + overrides)                          │
│   ├─ analytics (filters, percentiles, grouping, daily series)            │
│   ├─ prompts (versions, render, diff)                                    │
│   └─ evals (recorded/live runs, scorers, judge, comparison)              │
│ SQLite (node:sqlite)                                                     │
│   traces · spans · trace_tags · prompts · datasets · eval runs/results   │
│ Dashboard (inline HTML/CSS/JS/SVG, served by the same process)           │
└───────────────────────────────────────────────────────────────────────────┘
```

Design choices:

- **Zero runtime dependencies.** Node's built-in HTTP server and SQLite keep
  the quickstart to install → seed → serve. There is no Postgres, Redis, or
  queue to operate for a local/team deployment.
- **SQLite first, not SQLite forever.** The schema uses indexes for the main
  query patterns (time, status, model, tag, cost, duration). Percentiles and
  grouping are computed in process, which is simple and fast at local scale;
  a high-volume multi-tenant deployment would move analytics to a columnar
  store.
- **Recorded evals are first-class.** Live model calls are nondeterministic
  and cost money. Recorded outputs make prompt/scorer changes reproducible in
  CI, while live mode is available when you explicitly configure an endpoint.
- **Costs are estimates.** Token counts come from the caller/provider; prices
  are editable configuration. Vigil never presents bundled example prices as
  authoritative billing data.

See [docs/architecture.md](docs/architecture.md) and
[docs/api.md](docs/api.md) for details.

## SDK

The SDK is in-repo and has its own entry point (`vigil-llm-observability/sdk`
when published, or `src/sdk/index.ts` in this repository).

```ts
import { VigilClient, wrapOpenAIClient } from 'vigil-llm-observability/sdk';

const vigil = new VigilClient({
  endpoint: 'http://127.0.0.1:4318',
  // apiKey: process.env.VIGIL_API_KEY,
});

const trace = vigil.startTrace('support-agent', {
  tags: ['prod', 'support'],
  input: { question: 'Why did my invoice increase?' },
});

const documents = await trace.withSpan(
  'knowledge.search',
  { type: 'retrieval', input: { query: 'invoice increase' } },
  async () => searchKnowledgeBase('invoice increase'),
);

const openai = wrapOpenAIClient(rawOpenAIClient, vigil, {
  trace,
  provider: 'openai',
  prompt: { name: 'support-answer', version: 3 },
});

const response = await openai.chat.completions.create({
  model: 'gpt-4o-mini',
  messages: [{ role: 'user', content: 'Why did my invoice increase?' }],
});

trace.end({ output: response.choices[0]?.message?.content });
await vigil.close();
```

The client batches spans/traces, flushes on size or interval, supports child
spans, and the OpenAI-compatible wrapper records model, tokens, latency,
output, and errors automatically.

## API summary

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Status and row counts. Public. |
| `POST` | `/v1/ingest` | Batch-ingest `{ traces, spans }`. |
| `POST` | `/v1/traces` | Ingest one trace or an array. |
| `POST` | `/v1/spans` | Ingest one span or an array. |
| `GET` | `/v1/traces` | Filter/paginate traces. |
| `GET` | `/v1/traces/:id` | Trace detail with span tree. |
| `GET` | `/v1/analytics?groupBy=model\|day\|tag` | Summary, groups, daily series. |
| `GET` | `/v1/pricing` | Example pricing defaults + overrides. |
| `PUT` | `/v1/pricing/:model` | Store a pricing override. |
| `POST` | `/v1/prompts` | Create the next prompt version. |
| `GET` | `/v1/prompts/:name` | List prompt versions. |
| `GET` | `/v1/prompts/:name/diff?from=1&to=2` | Diff two versions. |
| `POST` | `/v1/prompts/:name/render` | Render with variables. |
| `POST` | `/v1/datasets/import` | Import/replace a dataset. |
| `GET` | `/v1/datasets/:id/export` | Export a dataset as JSON. |
| `POST` | `/v1/evals/runs` | Run a recorded or live evaluation. |
| `GET` | `/v1/evals/runs/:id` | Eval run with per-case results. |
| `GET` | `/v1/evals/compare?baseline=…&candidate=…` | Compare two runs. |

When `VIGIL_API_KEY` is set, every `/v1/*` route requires
`Authorization: Bearer <key>`. The dashboard prompts for the key once and
stores it in browser local storage.

Example ingestion:

```bash
curl -X POST http://127.0.0.1:4318/v1/ingest \
  -H 'content-type: application/json' \
  -d '{
    "traces": [{
      "name": "support-agent",
      "tags": ["prod"],
      "spans": [{
        "name": "llm.answer",
        "type": "llm",
        "model": "gpt-4o-mini",
        "provider": "openai",
        "input": {"question": "Refund window?"},
        "output": "30 days",
        "promptTokens": 420,
        "completionTokens": 38,
        "latencyMs": 812
      }]
    }]
  }'
```

## Evaluation example

Recorded mode needs no model endpoint:

```bash
curl -X POST http://127.0.0.1:4318/v1/evals/runs \
  -H 'content-type: application/json' \
  -d '{
    "datasetName": "support-quality",
    "promptName": "support-answer",
    "promptVersion": 3,
    "model": "gpt-4o-mini",
    "mode": "recorded",
    "recordedOutputs": {
      "refund-window": {"output": "Refunds are available for 30 days.", "latencyMs": 640}
    },
    "scorers": [{"type": "contains"}, {"type": "latency_budget", "maxMs": 2500}]
  }'
```

Live mode uses an OpenAI-compatible endpoint:

```bash
export VIGIL_EVAL_BASE_URL=https://api.openai.com/v1
export VIGIL_EVAL_API_KEY=sk-...
export VIGIL_EVAL_MODEL=gpt-4o-mini
```

LLM-as-judge uses `VIGIL_JUDGE_*` when set and otherwise falls back to the
eval endpoint.

## CLI

```bash
vigil serve [--host 127.0.0.1] [--port 4318] [--db ./vigil.db] [--api-key KEY]
vigil seed [--force]
vigil pricing
vigil traces [--limit 20]
vigil eval run --dataset support-quality --recorded outputs.json --prompt support-answer
vigil eval compare BASELINE_RUN_ID CANDIDATE_RUN_ID
```

## Configuration

See [.env.example](.env.example).

| Variable | Default | Purpose |
| --- | --- | --- |
| `VIGIL_HOST` | `127.0.0.1` | Bind host. |
| `VIGIL_PORT` | `4318` | HTTP port. |
| `VIGIL_DB` | `./vigil.db` | SQLite database path. |
| `VIGIL_API_KEY` | unset | Bearer key for `/v1/*`; unset means open local dev. |
| `VIGIL_PRICING_JSON` | unset | Pricing overrides by model, USD per 1M tokens. |
| `VIGIL_EVAL_BASE_URL` | unset | OpenAI-compatible base URL for live evals. |
| `VIGIL_EVAL_API_KEY` | unset | API key for live evals. |
| `VIGIL_EVAL_MODEL` | unset | Default live eval model. |
| `VIGIL_JUDGE_BASE_URL` | eval base URL | OpenAI-compatible judge endpoint. |
| `VIGIL_JUDGE_API_KEY` | eval API key | Judge API key. |
| `VIGIL_JUDGE_MODEL` | eval model | Judge model. |

## Development

```bash
npm install
npm run check        # strict typecheck: src + tests
npm run lint         # eslint
npm run format:check # prettier
npm test             # vitest, external LLM calls mocked
npm run build        # tsc -> dist/
```

Docker:

```bash
docker build -t vigil .
docker run --rm -p 4318:4318 -v vigil-data:/data vigil
```

## What Vigil is / is not

**Vigil is:**

- A local-first observability + evaluation loop for LLM apps and agents:
  traces, cost/latency analytics, prompt versions, datasets, scorers, and
  regression comparison in one process.
- A portfolio-quality codebase: strict TypeScript, zero runtime dependencies,
  typed SDK and CLI, seeded demo data, and CI on every push.

**Vigil is not:**

- A multi-tenant SaaS. There is one API key, no organizations, billing, RBAC,
  or tenant isolation.
- A billing system. Costs are estimates from token counts and editable price
  configuration.
- A high-volume analytics warehouse. SQLite is deliberate for quickstart and
  team-scale self-hosting; very large trace volumes belong in a columnar
  store.
- A clone of Langfuse, LangSmith, or Helicone. The category is the
  inspiration; the data model, API, SDK, dashboard, and implementation are
  original.

## Roadmap

- OpenTelemetry OTLP ingestion.
- Python SDK.
- Alert rules for error rate, p95 latency, and daily cost.
- Dataset creation from selected production traces.
- Human annotation queues and score calibration for LLM judges.
- Postgres/ClickHouse storage adapters for larger deployments.
- CI gate command that exits non-zero on eval regression.

## License

MIT — see [LICENSE](LICENSE).
