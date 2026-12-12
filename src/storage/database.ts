import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { latencySummary, round } from '../core/analytics.js';
import {
  PricingEngine,
  roundCost,
  type ModelPricing,
  type PricingOverrides,
} from '../core/pricing.js';
import { extractVariables } from '../core/prompts.js';
import {
  NotFoundError,
  ValidationError,
  type AnalyticsGroup,
  type AnalyticsResponse,
  type AnalyticsSummary,
  type DatasetCaseInput,
  type DatasetCaseRecord,
  type DatasetRecord,
  type EvalComparison,
  type EvalResultRecord,
  type EvalRunRecord,
  type JsonValue,
  type PromptRecord,
  type SpanInput,
  type SpanRecord,
  type TraceDetail,
  type TraceFilters,
  type TraceInput,
  type TraceRecord,
} from '../core/types.js';
import { newId, parseTimestamp, type IngestPayload } from '../core/validation.js';

type Row = Record<string, unknown>;

function json(value: unknown): string {
  return JSON.stringify(value ?? null);
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || value.length === 0) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function numberValue(value: unknown): number {
  return typeof value === 'number' ? value : Number(value ?? 0);
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : String(value ?? '');
}

function nullableString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export interface VigilDatabaseOptions {
  pricingOverrides?: PricingOverrides;
}

export class VigilDatabase {
  private readonly db: DatabaseSync;
  private readonly pricingOverrides: PricingOverrides;

  constructor(path = ':memory:', options: VigilDatabaseOptions = {}) {
    if (path !== ':memory:') mkdirSync(dirname(path) || '.', { recursive: true });
    this.db = new DatabaseSync(path);
    this.pricingOverrides = options.pricingOverrides ?? {};
    this.db.exec(
      'PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;',
    );
    this.migrate();
  }

  close(): void {
    this.db.close();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS traces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ok',
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        duration_ms REAL NOT NULL DEFAULT 0,
        input_json TEXT,
        output_json TEXT,
        tags_json TEXT NOT NULL DEFAULT '[]',
        metadata_json TEXT NOT NULL DEFAULT '{}',
        prompt_name TEXT,
        prompt_version INTEGER,
        span_count INTEGER NOT NULL DEFAULT 0,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        models_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS spans (
        id TEXT PRIMARY KEY,
        trace_id TEXT NOT NULL REFERENCES traces(id) ON DELETE CASCADE,
        parent_span_id TEXT,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        model TEXT,
        provider TEXT,
        input_json TEXT,
        output_json TEXT,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        latency_ms REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'ok',
        error TEXT,
        tags_json TEXT NOT NULL DEFAULT '[]',
        metadata_json TEXT NOT NULL DEFAULT '{}',
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        prompt_name TEXT,
        prompt_version INTEGER
      );
      CREATE TABLE IF NOT EXISTS trace_tags (
        trace_id TEXT NOT NULL REFERENCES traces(id) ON DELETE CASCADE,
        tag TEXT NOT NULL,
        PRIMARY KEY (trace_id, tag)
      );
      CREATE TABLE IF NOT EXISTS pricing_overrides (
        model TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        input_per_million REAL NOT NULL,
        output_per_million REAL NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS prompts (
        name TEXT NOT NULL,
        version INTEGER NOT NULL,
        template TEXT NOT NULL,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        PRIMARY KEY (name, version)
      );
      CREATE TABLE IF NOT EXISTS datasets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS dataset_cases (
        id TEXT PRIMARY KEY,
        dataset_id TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
        case_key TEXT NOT NULL,
        input_json TEXT,
        expected_json TEXT,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        scorers_json TEXT NOT NULL DEFAULT '[]',
        position INTEGER NOT NULL,
        UNIQUE (dataset_id, case_key)
      );
      CREATE TABLE IF NOT EXISTS eval_runs (
        id TEXT PRIMARY KEY,
        dataset_id TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        prompt_name TEXT,
        prompt_version INTEGER,
        model TEXT,
        provider TEXT,
        mode TEXT NOT NULL,
        status TEXT NOT NULL,
        config_json TEXT NOT NULL DEFAULT '{}',
        total_cases INTEGER NOT NULL DEFAULT 0,
        passed_cases INTEGER NOT NULL DEFAULT 0,
        pass_rate REAL NOT NULL DEFAULT 0,
        mean_score REAL NOT NULL DEFAULT 0,
        total_cost_usd REAL NOT NULL DEFAULT 0,
        total_latency_ms REAL NOT NULL DEFAULT 0,
        started_at INTEGER NOT NULL,
        completed_at INTEGER NOT NULL,
        error TEXT
      );
      CREATE TABLE IF NOT EXISTS eval_results (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES eval_runs(id) ON DELETE CASCADE,
        case_id TEXT NOT NULL,
        case_key TEXT NOT NULL,
        output_json TEXT,
        scores_json TEXT NOT NULL DEFAULT '[]',
        score REAL NOT NULL DEFAULT 0,
        passed INTEGER NOT NULL DEFAULT 0,
        latency_ms REAL NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        error TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_traces_started ON traces(started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_traces_status_started ON traces(status, started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_traces_cost ON traces(cost_usd);
      CREATE INDEX IF NOT EXISTS idx_traces_duration ON traces(duration_ms);
      CREATE INDEX IF NOT EXISTS idx_spans_trace_started ON spans(trace_id, started_at);
      CREATE INDEX IF NOT EXISTS idx_spans_model_started ON spans(model, started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_spans_status_started ON spans(status, started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_trace_tags_tag ON trace_tags(tag, trace_id);
      CREATE INDEX IF NOT EXISTS idx_prompts_name_version ON prompts(name, version DESC);
      CREATE INDEX IF NOT EXISTS idx_dataset_cases_dataset ON dataset_cases(dataset_id, position);
      CREATE INDEX IF NOT EXISTS idx_eval_runs_dataset_started ON eval_runs(dataset_id, started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_eval_results_run ON eval_results(run_id, case_key);
    `);
  }

  clearAll(): void {
    this.db.exec(`
      DELETE FROM eval_results;
      DELETE FROM eval_runs;
      DELETE FROM dataset_cases;
      DELETE FROM datasets;
      DELETE FROM prompts;
      DELETE FROM trace_tags;
      DELETE FROM spans;
      DELETE FROM traces;
    `);
  }

  counts(): { traces: number; spans: number; prompts: number; datasets: number; evalRuns: number } {
    const one = (table: string) =>
      numberValue((this.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as Row).n);
    return {
      traces: one('traces'),
      spans: one('spans'),
      prompts: one('prompts'),
      datasets: one('datasets'),
      evalRuns: one('eval_runs'),
    };
  }

  pricingEngine(): PricingEngine {
    const stored = this.db
      .prepare(
        'SELECT model, provider, input_per_million, output_per_million FROM pricing_overrides',
      )
      .all() as Row[];
    return new PricingEngine(
      this.pricingOverrides,
      stored.map((row) => ({
        model: stringValue(row.model),
        provider: stringValue(row.provider),
        inputPerMillion: numberValue(row.input_per_million),
        outputPerMillion: numberValue(row.output_per_million),
      })),
    );
  }

  listPricing(): ModelPricing[] {
    return this.pricingEngine().list();
  }

  setPricingOverride(pricing: ModelPricing): ModelPricing {
    if (pricing.inputPerMillion < 0 || pricing.outputPerMillion < 0) {
      throw new ValidationError('pricing values must be non-negative');
    }
    this.db
      .prepare(
        `INSERT INTO pricing_overrides (model, provider, input_per_million, output_per_million, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(model) DO UPDATE SET provider=excluded.provider,
           input_per_million=excluded.input_per_million,
           output_per_million=excluded.output_per_million,
           updated_at=excluded.updated_at`,
      )
      .run(
        pricing.model.toLowerCase(),
        pricing.provider,
        pricing.inputPerMillion,
        pricing.outputPerMillion,
        Date.now(),
      );
    return pricing;
  }

  ingest(payload: IngestPayload): { traceIds: string[]; spanIds: string[] } {
    const traceIds = new Set<string>();
    const spanIds: string[] = [];
    const touched = new Set<string>();
    this.db.exec('BEGIN');
    try {
      for (const trace of payload.traces) {
        const id = this.upsertTrace(trace);
        traceIds.add(id);
        touched.add(id);
        for (const span of trace.spans ?? []) {
          const spanId = this.upsertSpan(span, id, touched);
          spanIds.push(spanId);
        }
      }
      for (const span of payload.spans) {
        const traceId = span.traceId ?? newId('trace');
        this.ensureTrace(traceId, span);
        traceIds.add(traceId);
        touched.add(traceId);
        spanIds.push(this.upsertSpan(span, traceId, touched));
      }
      for (const traceId of touched) this.recomputeTrace(traceId);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return { traceIds: [...traceIds], spanIds };
  }

  private ensureTrace(id: string, span?: SpanInput): void {
    const existing = this.db.prepare('SELECT id FROM traces WHERE id = ?').get(id);
    if (existing) return;
    const started = typeof span?.startedAt === 'number' ? span.startedAt : Date.now();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO traces (id, name, status, started_at, tags_json, metadata_json, created_at, updated_at)
         VALUES (?, ?, 'ok', ?, '[]', '{}', ?, ?)`,
      )
      .run(
        id,
        span?.metadata?.traceName ? String(span.metadata.traceName) : 'Untitled trace',
        started,
        now,
        now,
      );
  }

  private upsertTrace(input: TraceInput): string {
    const id = input.id ?? newId('trace');
    const now = Date.now();
    const started =
      typeof input.startedAt === 'number'
        ? input.startedAt
        : typeof input.spans?.[0]?.startedAt === 'number'
          ? input.spans[0].startedAt
          : now;
    const ended = typeof input.endedAt === 'number' ? input.endedAt : null;
    const duration = input.durationMs ?? (ended !== null ? Math.max(0, ended - started) : 0);
    this.db
      .prepare(
        `INSERT INTO traces (
          id, name, status, started_at, ended_at, duration_ms, input_json, output_json,
          tags_json, metadata_json, prompt_name, prompt_version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name=excluded.name,
          status=excluded.status,
          started_at=excluded.started_at,
          ended_at=COALESCE(excluded.ended_at, traces.ended_at),
          duration_ms=CASE WHEN excluded.duration_ms > 0 THEN excluded.duration_ms ELSE traces.duration_ms END,
          input_json=COALESCE(excluded.input_json, traces.input_json),
          output_json=COALESCE(excluded.output_json, traces.output_json),
          tags_json=excluded.tags_json,
          metadata_json=excluded.metadata_json,
          prompt_name=COALESCE(excluded.prompt_name, traces.prompt_name),
          prompt_version=COALESCE(excluded.prompt_version, traces.prompt_version),
          updated_at=excluded.updated_at`,
      )
      .run(
        id,
        input.name,
        input.status ?? 'ok',
        started,
        ended,
        duration,
        input.input === undefined ? null : json(input.input),
        input.output === undefined ? null : json(input.output),
        json(input.tags ?? []),
        json(input.metadata ?? {}),
        input.promptName ?? input.prompt?.name ?? null,
        input.promptVersion ?? input.prompt?.version ?? null,
        now,
        now,
      );
    return id;
  }

  private upsertSpan(input: SpanInput, traceId: string, touched: Set<string>): string {
    const id = input.id ?? newId('span');
    const existing = this.db.prepare('SELECT trace_id FROM spans WHERE id = ?').get(id) as
      Row | undefined;
    if (existing) touched.add(stringValue(existing.trace_id));
    const now = Date.now();
    const started = typeof input.startedAt === 'number' ? input.startedAt : now;
    const latency =
      input.latencyMs ??
      (typeof input.endedAt === 'number' ? Math.max(0, input.endedAt - started) : 0);
    const ended =
      typeof input.endedAt === 'number' ? input.endedAt : latency > 0 ? started + latency : null;
    const promptTokens = input.promptTokens ?? 0;
    const completionTokens = input.completionTokens ?? 0;
    const totalTokens = input.totalTokens ?? promptTokens + completionTokens;
    const cost =
      input.costUsd ??
      this.pricingEngine().calculate({
        model: input.model,
        provider: input.provider,
        promptTokens,
        completionTokens,
      });
    this.db
      .prepare(
        `INSERT INTO spans (
          id, trace_id, parent_span_id, name, type, model, provider, input_json, output_json,
          prompt_tokens, completion_tokens, total_tokens, cost_usd, latency_ms, status, error,
          tags_json, metadata_json, started_at, ended_at, prompt_name, prompt_version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          trace_id=excluded.trace_id, parent_span_id=excluded.parent_span_id, name=excluded.name,
          type=excluded.type, model=excluded.model, provider=excluded.provider,
          input_json=excluded.input_json, output_json=excluded.output_json,
          prompt_tokens=excluded.prompt_tokens, completion_tokens=excluded.completion_tokens,
          total_tokens=excluded.total_tokens, cost_usd=excluded.cost_usd,
          latency_ms=excluded.latency_ms, status=excluded.status, error=excluded.error,
          tags_json=excluded.tags_json, metadata_json=excluded.metadata_json,
          started_at=excluded.started_at, ended_at=excluded.ended_at,
          prompt_name=excluded.prompt_name, prompt_version=excluded.prompt_version`,
      )
      .run(
        id,
        traceId,
        input.parentSpanId ?? null,
        input.name,
        input.type ?? 'custom',
        input.model ?? null,
        input.provider ?? null,
        input.input === undefined ? null : json(input.input),
        input.output === undefined ? null : json(input.output),
        promptTokens,
        completionTokens,
        totalTokens,
        roundCost(cost),
        latency,
        input.status ?? 'ok',
        input.error ?? null,
        json(input.tags ?? []),
        json(input.metadata ?? {}),
        started,
        ended,
        input.promptName ?? input.prompt?.name ?? null,
        input.promptVersion ?? input.prompt?.version ?? null,
      );
    return id;
  }

  private recomputeTrace(traceId: string): void {
    const trace = this.db.prepare('SELECT * FROM traces WHERE id = ?').get(traceId) as
      Row | undefined;
    if (!trace) return;
    const spans = this.db
      .prepare('SELECT * FROM spans WHERE trace_id = ? ORDER BY started_at, id')
      .all(traceId) as Row[];
    const promptTokens = spans.reduce((sum, row) => sum + numberValue(row.prompt_tokens), 0);
    const completionTokens = spans.reduce(
      (sum, row) => sum + numberValue(row.completion_tokens),
      0,
    );
    const totalTokens = spans.reduce((sum, row) => sum + numberValue(row.total_tokens), 0);
    const cost = roundCost(spans.reduce((sum, row) => sum + numberValue(row.cost_usd), 0));
    const models = [
      ...new Set(
        spans.map((row) => nullableString(row.model)).filter((v): v is string => Boolean(v)),
      ),
    ].sort();
    const spanStart = spans.length
      ? Math.min(...spans.map((row) => numberValue(row.started_at)))
      : null;
    const spanEnd = spans.length
      ? Math.max(
          ...spans.map((row) =>
            row.ended_at === null
              ? numberValue(row.started_at) + numberValue(row.latency_ms)
              : numberValue(row.ended_at),
          ),
        )
      : null;
    const started =
      spanStart === null
        ? numberValue(trace.started_at)
        : Math.min(numberValue(trace.started_at), spanStart);
    const ended = spanEnd ?? (trace.ended_at === null ? null : numberValue(trace.ended_at));
    const duration =
      ended !== null && ended > started
        ? ended - started
        : Math.max(
            numberValue(trace.duration_ms),
            ...spans.map((row) => numberValue(row.latency_ms)),
            0,
          );
    const status =
      trace.status === 'error' || spans.some((row) => row.status === 'error') ? 'error' : 'ok';
    const tags = new Set<string>(parseJson<string[]>(trace.tags_json, []));
    for (const span of spans) {
      for (const tag of parseJson<string[]>(span.tags_json, [])) tags.add(tag);
    }
    this.db
      .prepare(
        `UPDATE traces SET status=?, started_at=?, ended_at=?, duration_ms=?, span_count=?,
          prompt_tokens=?, completion_tokens=?, total_tokens=?, cost_usd=?, models_json=?, updated_at=?
         WHERE id=?`,
      )
      .run(
        status,
        started,
        ended,
        duration,
        spans.length,
        promptTokens,
        completionTokens,
        totalTokens,
        cost,
        json(models),
        Date.now(),
        traceId,
      );
    this.db.prepare('DELETE FROM trace_tags WHERE trace_id = ?').run(traceId);
    const insertTag = this.db.prepare(
      'INSERT OR IGNORE INTO trace_tags (trace_id, tag) VALUES (?, ?)',
    );
    for (const tag of tags) insertTag.run(traceId, tag);
  }

  private traceWhere(filters: TraceFilters): { sql: string; params: Array<string | number> } {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    const from = parseTimestamp(filters.from, 'from');
    const to = parseTimestamp(filters.to, 'to');
    if (from !== undefined) {
      clauses.push('t.started_at >= ?');
      params.push(from);
    }
    if (to !== undefined) {
      clauses.push('t.started_at <= ?');
      params.push(to);
    }
    if (filters.status) {
      clauses.push('t.status = ?');
      params.push(filters.status);
    }
    if (filters.model) {
      clauses.push('EXISTS (SELECT 1 FROM spans s WHERE s.trace_id=t.id AND s.model=?)');
      params.push(filters.model);
    }
    if (filters.tag) {
      clauses.push('EXISTS (SELECT 1 FROM trace_tags tt WHERE tt.trace_id=t.id AND tt.tag=?)');
      params.push(filters.tag);
    }
    if (filters.minCostUsd !== undefined) {
      clauses.push('t.cost_usd >= ?');
      params.push(filters.minCostUsd);
    }
    if (filters.maxCostUsd !== undefined) {
      clauses.push('t.cost_usd <= ?');
      params.push(filters.maxCostUsd);
    }
    if (filters.minLatencyMs !== undefined) {
      clauses.push('t.duration_ms >= ?');
      params.push(filters.minLatencyMs);
    }
    if (filters.maxLatencyMs !== undefined) {
      clauses.push('t.duration_ms <= ?');
      params.push(filters.maxLatencyMs);
    }
    if (filters.query) {
      const like = `%${filters.query}%`;
      clauses.push(
        `(t.id LIKE ? OR t.name LIKE ? OR t.input_json LIKE ? OR t.output_json LIKE ? OR
          EXISTS (SELECT 1 FROM spans s WHERE s.trace_id=t.id AND
            (s.name LIKE ? OR s.model LIKE ? OR s.input_json LIKE ? OR s.output_json LIKE ? OR s.error LIKE ?)))`,
      );
      params.push(like, like, like, like, like, like, like, like, like);
    }
    return { sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
  }

  listTraces(filters: TraceFilters = {}): { total: number; items: TraceRecord[] } {
    const limit = Math.min(200, Math.max(1, filters.limit ?? 50));
    const offset = Math.max(0, filters.offset ?? 0);
    const where = this.traceWhere(filters);
    const total = numberValue(
      (
        this.db
          .prepare(`SELECT COUNT(*) AS n FROM traces t ${where.sql}`)
          .get(...where.params) as Row
      ).n,
    );
    const rows = this.db
      .prepare(
        `SELECT t.* FROM traces t ${where.sql} ORDER BY t.started_at DESC, t.id DESC LIMIT ? OFFSET ?`,
      )
      .all(...where.params, limit, offset) as Row[];
    return { total, items: rows.map((row) => this.mapTrace(row)) };
  }

  getTrace(id: string): TraceDetail {
    const row = this.db.prepare('SELECT * FROM traces WHERE id = ?').get(id) as Row | undefined;
    if (!row) throw new NotFoundError(`Trace ${id} was not found`);
    const spans = this.db
      .prepare('SELECT * FROM spans WHERE trace_id = ? ORDER BY started_at, id')
      .all(id) as Row[];
    return { ...this.mapTrace(row), spans: spans.map((span) => this.mapSpan(span)) };
  }

  analytics(
    filters: TraceFilters = {},
    groupBy: 'model' | 'day' | 'tag' | null = null,
  ): AnalyticsResponse {
    const where = this.traceWhere(filters);
    const traces = this.db
      .prepare(`SELECT t.* FROM traces t ${where.sql} ORDER BY t.started_at`)
      .all(...where.params) as Row[];
    const traceIds = new Set(traces.map((row) => stringValue(row.id)));
    let spans = (this.db.prepare('SELECT * FROM spans ORDER BY started_at').all() as Row[]).filter(
      (row) => traceIds.has(stringValue(row.trace_id)),
    );
    if (filters.model) spans = spans.filter((row) => row.model === filters.model);

    const summary = this.summarize(traces, spans);
    const byDay = new Map<string, Row[]>();
    for (const trace of traces) {
      const date = iso(numberValue(trace.started_at)).slice(0, 10);
      byDay.set(date, [...(byDay.get(date) ?? []), trace]);
    }
    const series = [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, dayTraces]) => {
        const ids = new Set(dayTraces.map((row) => stringValue(row.id)));
        const daySpans = spans.filter((row) => ids.has(stringValue(row.trace_id)));
        return {
          date,
          traceCount: dayTraces.length,
          errorCount: dayTraces.filter((row) => row.status === 'error').length,
          costUsd: roundCost(daySpans.reduce((sum, row) => sum + numberValue(row.cost_usd), 0)),
          totalTokens: daySpans.reduce((sum, row) => sum + numberValue(row.total_tokens), 0),
          p95LatencyMs: latencySummary(dayTraces.map((row) => numberValue(row.duration_ms))).p95,
        };
      });

    let groups: AnalyticsGroup[] = [];
    if (groupBy === 'model') {
      const grouped = new Map<string, Row[]>();
      for (const span of spans) {
        const key = nullableString(span.model) ?? 'unknown';
        grouped.set(key, [...(grouped.get(key) ?? []), span]);
      }
      groups = [...grouped.entries()].map(([key, groupSpans]) => {
        const ids = new Set(groupSpans.map((row) => stringValue(row.trace_id)));
        return {
          key,
          ...this.summarize(
            traces.filter((row) => ids.has(stringValue(row.id))),
            groupSpans,
            true,
          ),
        };
      });
    } else if (groupBy === 'day') {
      groups = [...byDay.entries()].map(([key, dayTraces]) => {
        const ids = new Set(dayTraces.map((row) => stringValue(row.id)));
        return {
          key,
          ...this.summarize(
            dayTraces,
            spans.filter((row) => ids.has(stringValue(row.trace_id))),
          ),
        };
      });
    } else if (groupBy === 'tag') {
      const tagRows = this.db
        .prepare('SELECT trace_id, tag FROM trace_tags ORDER BY tag')
        .all() as Row[];
      const grouped = new Map<string, Set<string>>();
      for (const row of tagRows) {
        const traceId = stringValue(row.trace_id);
        if (!traceIds.has(traceId)) continue;
        const tag = stringValue(row.tag);
        if (!grouped.has(tag)) grouped.set(tag, new Set());
        grouped.get(tag)!.add(traceId);
      }
      groups = [...grouped.entries()].map(([key, ids]) => ({
        key,
        ...this.summarize(
          traces.filter((row) => ids.has(stringValue(row.id))),
          spans.filter((row) => ids.has(stringValue(row.trace_id))),
        ),
      }));
    }
    groups.sort((a, b) => b.costUsd - a.costUsd || b.traceCount - a.traceCount);
    return { summary, groupBy, groups, series };
  }

  private summarize(traces: Row[], spans: Row[], spanLatency = false): AnalyticsSummary {
    const latencies = spanLatency
      ? spans.map((row) => numberValue(row.latency_ms))
      : traces.map((row) => numberValue(row.duration_ms));
    const errorCount = spanLatency
      ? spans.filter((row) => row.status === 'error').length
      : traces.filter((row) => row.status === 'error').length;
    const denominator = spanLatency ? spans.length : traces.length;
    return {
      traceCount: new Set(traces.map((row) => stringValue(row.id))).size,
      spanCount: spans.length,
      errorCount,
      errorRate: denominator ? round(errorCount / denominator, 6) : 0,
      promptTokens: spans.reduce((sum, row) => sum + numberValue(row.prompt_tokens), 0),
      completionTokens: spans.reduce((sum, row) => sum + numberValue(row.completion_tokens), 0),
      totalTokens: spans.reduce((sum, row) => sum + numberValue(row.total_tokens), 0),
      costUsd: roundCost(spans.reduce((sum, row) => sum + numberValue(row.cost_usd), 0)),
      latencyMs: latencySummary(latencies),
    };
  }

  createPrompt(input: {
    name: string;
    template: string;
    metadata?: Record<string, JsonValue>;
  }): PromptRecord {
    const now = Date.now();
    const row = this.db
      .prepare('SELECT COALESCE(MAX(version), 0) AS version FROM prompts WHERE name = ?')
      .get(input.name) as Row;
    const version = numberValue(row.version) + 1;
    this.db
      .prepare(
        'INSERT INTO prompts (name, version, template, metadata_json, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(input.name, version, input.template, json(input.metadata ?? {}), now);
    return this.getPrompt(input.name, version);
  }

  listPrompts(): Array<{
    name: string;
    latestVersion: number;
    versions: number;
    updatedAt: string;
  }> {
    const rows = this.db
      .prepare(
        `SELECT name, MAX(version) AS latest, COUNT(*) AS versions, MAX(created_at) AS updated
         FROM prompts GROUP BY name ORDER BY name`,
      )
      .all() as Row[];
    return rows.map((row) => ({
      name: stringValue(row.name),
      latestVersion: numberValue(row.latest),
      versions: numberValue(row.versions),
      updatedAt: iso(numberValue(row.updated)),
    }));
  }

  listPromptVersions(name: string): PromptRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM prompts WHERE name = ? ORDER BY version DESC')
      .all(name) as Row[];
    if (rows.length === 0) throw new NotFoundError(`Prompt ${name} was not found`);
    return rows.map((row) => this.mapPrompt(row));
  }

  getPrompt(name: string, version?: number): PromptRecord {
    const row = (
      version === undefined
        ? this.db
            .prepare('SELECT * FROM prompts WHERE name = ? ORDER BY version DESC LIMIT 1')
            .get(name)
        : this.db.prepare('SELECT * FROM prompts WHERE name = ? AND version = ?').get(name, version)
    ) as Row | undefined;
    if (!row) {
      throw new NotFoundError(
        version === undefined
          ? `Prompt ${name} was not found`
          : `Prompt ${name} v${version} was not found`,
      );
    }
    return this.mapPrompt(row);
  }

  createDataset(
    input: { name: string; description?: string; cases: DatasetCaseInput[] },
    options: { replace?: boolean } = {},
  ): DatasetRecord {
    const now = Date.now();
    const existing = this.db.prepare('SELECT * FROM datasets WHERE name = ?').get(input.name) as
      Row | undefined;
    if (existing && !options.replace) {
      throw new ValidationError(
        `Dataset ${input.name} already exists; import with replace=true to overwrite it`,
      );
    }
    const id = existing ? stringValue(existing.id) : newId('dataset');
    this.db.exec('BEGIN');
    try {
      if (existing) {
        this.db
          .prepare('UPDATE datasets SET description=?, updated_at=? WHERE id=?')
          .run(input.description ?? '', now, id);
        this.db.prepare('DELETE FROM dataset_cases WHERE dataset_id = ?').run(id);
      } else {
        this.db
          .prepare(
            'INSERT INTO datasets (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
          )
          .run(id, input.name, input.description ?? '', now, now);
      }
      const insert = this.db.prepare(
        `INSERT INTO dataset_cases
          (id, dataset_id, case_key, input_json, expected_json, metadata_json, scorers_json, position)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const seenKeys = new Set<string>();
      input.cases.forEach((item, index) => {
        const key = item.key ?? item.id ?? `case-${index + 1}`;
        if (seenKeys.has(key)) throw new ValidationError(`Duplicate dataset case key: ${key}`);
        seenKeys.add(key);
        insert.run(
          item.id ?? newId('case'),
          id,
          key,
          json(item.input),
          item.expected === undefined ? null : json(item.expected),
          json(item.metadata ?? {}),
          json(item.scorers ?? []),
          index,
        );
      });
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return this.getDataset(id);
  }

  listDatasets(): DatasetRecord[] {
    const rows = this.db
      .prepare(
        `SELECT d.*, COUNT(c.id) AS case_count FROM datasets d
         LEFT JOIN dataset_cases c ON c.dataset_id=d.id
         GROUP BY d.id ORDER BY d.updated_at DESC`,
      )
      .all() as Row[];
    return rows.map((row) => this.mapDataset(row));
  }

  getDataset(idOrName: string): DatasetRecord {
    const row = this.db
      .prepare(
        `SELECT d.*, COUNT(c.id) AS case_count FROM datasets d
         LEFT JOIN dataset_cases c ON c.dataset_id=d.id
         WHERE d.id=? OR d.name=? GROUP BY d.id`,
      )
      .get(idOrName, idOrName) as Row | undefined;
    if (!row) throw new NotFoundError(`Dataset ${idOrName} was not found`);
    const cases = this.db
      .prepare('SELECT * FROM dataset_cases WHERE dataset_id = ? ORDER BY position')
      .all(stringValue(row.id)) as Row[];
    return { ...this.mapDataset(row), cases: cases.map((item) => this.mapDatasetCase(item)) };
  }

  saveEvalRun(run: EvalRunRecord, results: EvalResultRecord[]): EvalRunRecord {
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          `INSERT INTO eval_runs (
            id, dataset_id, name, prompt_name, prompt_version, model, provider, mode, status,
            config_json, total_cases, passed_cases, pass_rate, mean_score, total_cost_usd,
            total_latency_ms, started_at, completed_at, error
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          run.id,
          run.datasetId,
          run.name,
          run.promptName,
          run.promptVersion,
          run.model,
          run.provider,
          run.mode,
          run.status,
          json(run.config),
          run.totalCases,
          run.passedCases,
          run.passRate,
          run.meanScore,
          run.totalCostUsd,
          run.totalLatencyMs,
          Date.parse(run.startedAt),
          Date.parse(run.completedAt),
          run.error,
        );
      const insert = this.db.prepare(
        `INSERT INTO eval_results (
          id, run_id, case_id, case_key, output_json, scores_json, score, passed,
          latency_ms, cost_usd, prompt_tokens, completion_tokens, error
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const item of results) {
        insert.run(
          item.id,
          run.id,
          item.caseId,
          item.caseKey,
          json(item.output),
          json(item.scores),
          item.score,
          item.passed ? 1 : 0,
          item.latencyMs,
          item.costUsd,
          item.promptTokens,
          item.completionTokens,
          item.error,
        );
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return this.getEvalRun(run.id);
  }

  listEvalRuns(datasetId?: string): EvalRunRecord[] {
    const rows = (
      datasetId
        ? this.db
            .prepare(
              `SELECT r.*, d.name AS dataset_name FROM eval_runs r JOIN datasets d ON d.id=r.dataset_id
               WHERE r.dataset_id=? ORDER BY r.started_at DESC`,
            )
            .all(datasetId)
        : this.db
            .prepare(
              `SELECT r.*, d.name AS dataset_name FROM eval_runs r JOIN datasets d ON d.id=r.dataset_id
               ORDER BY r.started_at DESC`,
            )
            .all()
    ) as Row[];
    return rows.map((row) => this.mapEvalRun(row));
  }

  getEvalRun(id: string): EvalRunRecord {
    const row = this.db
      .prepare(
        `SELECT r.*, d.name AS dataset_name FROM eval_runs r JOIN datasets d ON d.id=r.dataset_id WHERE r.id=?`,
      )
      .get(id) as Row | undefined;
    if (!row) throw new NotFoundError(`Eval run ${id} was not found`);
    const results = this.db
      .prepare('SELECT * FROM eval_results WHERE run_id = ? ORDER BY case_key')
      .all(id) as Row[];
    return { ...this.mapEvalRun(row), results: results.map((item) => this.mapEvalResult(item)) };
  }

  compareEvalRuns(baselineId: string, candidateId: string): EvalComparison {
    const baseline = this.getEvalRun(baselineId);
    const candidate = this.getEvalRun(candidateId);
    if (baseline.datasetId !== candidate.datasetId) {
      throw new ValidationError('Eval runs must use the same dataset to be compared');
    }
    const candidateByCase = new Map((candidate.results ?? []).map((item) => [item.caseId, item]));
    const improved: EvalComparison['improved'] = [];
    const regressed: EvalComparison['regressed'] = [];
    const unchanged: EvalComparison['unchanged'] = [];
    for (const base of baseline.results ?? []) {
      const next = candidateByCase.get(base.caseId);
      if (!next) continue;
      const item = {
        caseId: base.caseId,
        caseKey: base.caseKey,
        baselineScore: base.score,
        candidateScore: next.score,
      };
      if (next.score > base.score + 0.000001 || (!base.passed && next.passed)) improved.push(item);
      else if (next.score < base.score - 0.000001 || (base.passed && !next.passed))
        regressed.push(item);
      else unchanged.push(item);
    }
    return {
      baseline: {
        id: baseline.id,
        name: baseline.name,
        passRate: baseline.passRate,
        meanScore: baseline.meanScore,
        totalCostUsd: baseline.totalCostUsd,
      },
      candidate: {
        id: candidate.id,
        name: candidate.name,
        passRate: candidate.passRate,
        meanScore: candidate.meanScore,
        totalCostUsd: candidate.totalCostUsd,
      },
      passRateDelta: round(candidate.passRate - baseline.passRate, 6),
      meanScoreDelta: round(candidate.meanScore - baseline.meanScore, 6),
      costDeltaUsd: roundCost(candidate.totalCostUsd - baseline.totalCostUsd),
      regression: candidate.passRate < baseline.passRate,
      improved,
      regressed,
      unchanged,
    };
  }

  private mapTrace(row: Row): TraceRecord {
    const tags = this.db
      .prepare('SELECT tag FROM trace_tags WHERE trace_id = ? ORDER BY tag')
      .all(stringValue(row.id)) as Row[];
    return {
      id: stringValue(row.id),
      name: stringValue(row.name),
      status: row.status === 'error' ? 'error' : 'ok',
      startedAt: iso(numberValue(row.started_at)),
      endedAt: row.ended_at === null ? null : iso(numberValue(row.ended_at)),
      durationMs: numberValue(row.duration_ms),
      input: parseJson<JsonValue>(row.input_json, null),
      output: parseJson<JsonValue>(row.output_json, null),
      tags: tags.length
        ? tags.map((tag) => stringValue(tag.tag))
        : parseJson<string[]>(row.tags_json, []),
      metadata: parseJson<Record<string, JsonValue>>(row.metadata_json, {}),
      promptName: nullableString(row.prompt_name),
      promptVersion: row.prompt_version === null ? null : numberValue(row.prompt_version),
      spanCount: numberValue(row.span_count),
      promptTokens: numberValue(row.prompt_tokens),
      completionTokens: numberValue(row.completion_tokens),
      totalTokens: numberValue(row.total_tokens),
      costUsd: numberValue(row.cost_usd),
      models: parseJson<string[]>(row.models_json, []),
      createdAt: iso(numberValue(row.created_at)),
      updatedAt: iso(numberValue(row.updated_at)),
    };
  }

  private mapSpan(row: Row): SpanRecord {
    return {
      id: stringValue(row.id),
      traceId: stringValue(row.trace_id),
      parentSpanId: nullableString(row.parent_span_id),
      name: stringValue(row.name),
      type: stringValue(row.type) as SpanRecord['type'],
      model: nullableString(row.model),
      provider: nullableString(row.provider),
      input: parseJson<JsonValue>(row.input_json, null),
      output: parseJson<JsonValue>(row.output_json, null),
      promptTokens: numberValue(row.prompt_tokens),
      completionTokens: numberValue(row.completion_tokens),
      totalTokens: numberValue(row.total_tokens),
      costUsd: numberValue(row.cost_usd),
      latencyMs: numberValue(row.latency_ms),
      status: row.status === 'error' ? 'error' : 'ok',
      error: nullableString(row.error),
      tags: parseJson<string[]>(row.tags_json, []),
      metadata: parseJson<Record<string, JsonValue>>(row.metadata_json, {}),
      startedAt: iso(numberValue(row.started_at)),
      endedAt: row.ended_at === null ? null : iso(numberValue(row.ended_at)),
      promptName: nullableString(row.prompt_name),
      promptVersion: row.prompt_version === null ? null : numberValue(row.prompt_version),
    };
  }

  private mapPrompt(row: Row): PromptRecord {
    const template = stringValue(row.template);
    return {
      name: stringValue(row.name),
      version: numberValue(row.version),
      template,
      variables: extractVariables(template),
      metadata: parseJson<Record<string, JsonValue>>(row.metadata_json, {}),
      createdAt: iso(numberValue(row.created_at)),
    };
  }

  private mapDataset(row: Row): DatasetRecord {
    return {
      id: stringValue(row.id),
      name: stringValue(row.name),
      description: stringValue(row.description),
      caseCount: numberValue(row.case_count),
      createdAt: iso(numberValue(row.created_at)),
      updatedAt: iso(numberValue(row.updated_at)),
    };
  }

  private mapDatasetCase(row: Row): DatasetCaseRecord {
    return {
      id: stringValue(row.id),
      datasetId: stringValue(row.dataset_id),
      key: stringValue(row.case_key),
      input: parseJson<JsonValue>(row.input_json, null),
      expected: parseJson<JsonValue>(row.expected_json, null),
      metadata: parseJson<Record<string, JsonValue>>(row.metadata_json, {}),
      scorers: parseJson(row.scorers_json, []),
      position: numberValue(row.position),
    };
  }

  private mapEvalRun(row: Row): EvalRunRecord {
    return {
      id: stringValue(row.id),
      datasetId: stringValue(row.dataset_id),
      datasetName: stringValue(row.dataset_name),
      name: stringValue(row.name),
      promptName: nullableString(row.prompt_name),
      promptVersion: row.prompt_version === null ? null : numberValue(row.prompt_version),
      model: nullableString(row.model),
      provider: nullableString(row.provider),
      mode: row.mode === 'live' ? 'live' : 'recorded',
      status: row.status === 'failed' ? 'failed' : 'completed',
      config: parseJson<Record<string, JsonValue>>(row.config_json, {}),
      totalCases: numberValue(row.total_cases),
      passedCases: numberValue(row.passed_cases),
      passRate: numberValue(row.pass_rate),
      meanScore: numberValue(row.mean_score),
      totalCostUsd: numberValue(row.total_cost_usd),
      totalLatencyMs: numberValue(row.total_latency_ms),
      startedAt: iso(numberValue(row.started_at)),
      completedAt: iso(numberValue(row.completed_at)),
      error: nullableString(row.error),
    };
  }

  private mapEvalResult(row: Row): EvalResultRecord {
    return {
      id: stringValue(row.id),
      runId: stringValue(row.run_id),
      caseId: stringValue(row.case_id),
      caseKey: stringValue(row.case_key),
      output: parseJson<JsonValue>(row.output_json, null),
      scores: parseJson(row.scores_json, []),
      score: numberValue(row.score),
      passed: numberValue(row.passed) === 1,
      latencyMs: numberValue(row.latency_ms),
      costUsd: numberValue(row.cost_usd),
      promptTokens: numberValue(row.prompt_tokens),
      completionTokens: numberValue(row.completion_tokens),
      error: nullableString(row.error),
    };
  }
}
