import { afterEach, describe, expect, it } from 'vitest';
import { parseIngestPayload } from '../src/core/validation.js';
import { VigilDatabase } from '../src/storage/database.js';

let db: VigilDatabase | undefined;
afterEach(() => {
  db?.close();
  db = undefined;
});

function makeDb(): VigilDatabase {
  db = new VigilDatabase(':memory:');
  return db;
}

function seedTraces(database: VigilDatabase): void {
  database.ingest(
    parseIngestPayload({
      traces: [
        {
          id: 'trace-a',
          name: 'support-agent',
          startedAt: '2026-12-10T10:00:00Z',
          tags: ['prod', 'support'],
          input: { question: 'refund policy' },
          spans: [
            {
              id: 'span-a-root',
              name: 'agent',
              type: 'chain',
              startedAt: '2026-12-10T10:00:00Z',
              latencyMs: 2000,
            },
            {
              id: 'span-a-llm',
              parentSpanId: 'span-a-root',
              name: 'llm.answer',
              type: 'llm',
              model: 'gpt-4o-mini',
              provider: 'openai',
              promptTokens: 1000,
              completionTokens: 500,
              latencyMs: 1200,
              startedAt: '2026-12-10T10:00:01Z',
              output: 'Refunds are available for 30 days.',
              tags: ['billing'],
            },
          ],
        },
        {
          id: 'trace-b',
          name: 'rag-qa',
          startedAt: '2026-12-11T10:00:00Z',
          tags: ['staging', 'rag'],
          spans: [
            {
              id: 'span-b-llm',
              name: 'llm.answer',
              type: 'llm',
              model: 'claude-sonnet-4',
              provider: 'anthropic',
              promptTokens: 2000,
              completionTokens: 1000,
              latencyMs: 4000,
              startedAt: '2026-12-11T10:00:00Z',
              status: 'error',
              error: 'provider timeout',
            },
          ],
        },
      ],
    }),
  );
}

describe('VigilDatabase traces', () => {
  it('ingests nested traces and computes cost', () => {
    const database = makeDb();
    seedTraces(database);
    const trace = database.getTrace('trace-a');
    expect(trace.spanCount).toBe(2);
    expect(trace.totalTokens).toBe(1500);
    expect(trace.costUsd).toBeCloseTo(0.00045);
    expect(trace.models).toEqual(['gpt-4o-mini']);
  });

  it('marks a trace as error when any span errors', () => {
    const database = makeDb();
    seedTraces(database);
    expect(database.getTrace('trace-b').status).toBe('error');
  });

  it('unions trace and span tags', () => {
    const database = makeDb();
    seedTraces(database);
    expect(database.getTrace('trace-a').tags).toEqual(['billing', 'prod', 'support']);
  });

  it('creates a placeholder trace for standalone spans', () => {
    const database = makeDb();
    const result = database.ingest(
      parseIngestPayload({ spans: [{ id: 's1', traceId: 't1', name: 'tool', type: 'tool' }] }),
    );
    expect(result.traceIds).toEqual(['t1']);
    expect(database.getTrace('t1').spanCount).toBe(1);
  });

  it('upserts spans without duplicating them', () => {
    const database = makeDb();
    seedTraces(database);
    database.ingest(
      parseIngestPayload({
        spans: [
          {
            id: 'span-a-llm',
            traceId: 'trace-a',
            name: 'llm.answer',
            type: 'llm',
            model: 'gpt-4o-mini',
            promptTokens: 2000,
            completionTokens: 500,
            latencyMs: 900,
          },
        ],
      }),
    );
    const trace = database.getTrace('trace-a');
    expect(trace.spanCount).toBe(2);
    expect(trace.promptTokens).toBe(2000);
  });

  it('preserves explicitly supplied cost', () => {
    const database = makeDb();
    database.ingest(
      parseIngestPayload({
        spans: [{ traceId: 't', name: 'llm', type: 'llm', model: 'gpt-4o', costUsd: 1.25 }],
      }),
    );
    expect(database.getTrace('t').costUsd).toBe(1.25);
  });

  it.each([
    [{ model: 'gpt-4o-mini' }, ['trace-a']],
    [{ status: 'error' as const }, ['trace-b']],
    [{ tag: 'billing' }, ['trace-a']],
    [{ query: 'refund' }, ['trace-a']],
    [{ query: 'provider timeout' }, ['trace-b']],
    [{ minLatencyMs: 3000 }, ['trace-b']],
    [{ maxLatencyMs: 2500 }, ['trace-a']],
    [{ from: '2026-12-11T00:00:00Z' }, ['trace-b']],
    [{ to: '2026-12-10T23:59:59Z' }, ['trace-a']],
  ])('filters traces by %o', (filters, expected) => {
    const database = makeDb();
    seedTraces(database);
    expect(database.listTraces(filters).items.map((item) => item.id)).toEqual(expected);
  });

  it('filters by cost thresholds', () => {
    const database = makeDb();
    seedTraces(database);
    expect(database.listTraces({ minCostUsd: 0.01 }).items.map((item) => item.id)).toEqual([
      'trace-b',
    ]);
    expect(database.listTraces({ maxCostUsd: 0.001 }).items.map((item) => item.id)).toEqual([
      'trace-a',
    ]);
  });

  it('paginates traces', () => {
    const database = makeDb();
    seedTraces(database);
    const page = database.listTraces({ limit: 1, offset: 1 });
    expect(page.total).toBe(2);
    expect(page.items).toHaveLength(1);
  });

  it('throws a typed not-found error', () => {
    const database = makeDb();
    expect(() => database.getTrace('missing')).toThrow(/was not found/);
  });

  it('computes overview analytics', () => {
    const database = makeDb();
    seedTraces(database);
    const analytics = database.analytics();
    expect(analytics.summary.traceCount).toBe(2);
    expect(analytics.summary.spanCount).toBe(3);
    expect(analytics.summary.errorRate).toBe(0.5);
    expect(analytics.summary.totalTokens).toBe(4500);
    expect(analytics.series).toHaveLength(2);
  });

  it('groups analytics by model, day, and tag', () => {
    const database = makeDb();
    seedTraces(database);
    expect(database.analytics({}, 'model').groups.map((group) => group.key)).toEqual(
      expect.arrayContaining(['gpt-4o-mini', 'claude-sonnet-4', 'unknown']),
    );
    expect(database.analytics({}, 'day').groups).toHaveLength(2);
    expect(database.analytics({}, 'tag').groups.map((group) => group.key)).toContain('prod');
  });

  it('stores pricing overrides and uses them at ingest', () => {
    const database = makeDb();
    database.setPricingOverride({
      provider: 'local',
      model: 'local-model',
      inputPerMillion: 1,
      outputPerMillion: 2,
    });
    database.ingest(
      parseIngestPayload({
        spans: [
          {
            traceId: 't',
            name: 'llm',
            type: 'llm',
            model: 'local-model',
            promptTokens: 1_000_000,
            completionTokens: 1_000_000,
          },
        ],
      }),
    );
    expect(database.getTrace('t').costUsd).toBe(3);
  });
});

describe('VigilDatabase prompts and datasets', () => {
  it('versions prompts monotonically', () => {
    const database = makeDb();
    expect(database.createPrompt({ name: 'p', template: 'Hi {{name}}' }).version).toBe(1);
    expect(database.createPrompt({ name: 'p', template: 'Hello {{name}}' }).version).toBe(2);
    expect(database.getPrompt('p').template).toContain('Hello');
    expect(database.getPrompt('p', 1).template).toContain('Hi');
  });

  it('lists prompt summaries and versions', () => {
    const database = makeDb();
    database.createPrompt({ name: 'p', template: 'one' });
    database.createPrompt({ name: 'p', template: 'two' });
    expect(database.listPrompts()[0]).toMatchObject({ name: 'p', latestVersion: 2, versions: 2 });
    expect(database.listPromptVersions('p')).toHaveLength(2);
  });

  it('creates and reads datasets with cases', () => {
    const database = makeDb();
    const dataset = database.createDataset({
      name: 'qa',
      description: 'demo',
      cases: [{ key: 'one', input: 'q', expected: 'a' }],
    });
    expect(dataset.caseCount).toBe(1);
    expect(database.getDataset('qa').cases?.[0]?.key).toBe('one');
  });

  it('rejects duplicate dataset names unless replacing', () => {
    const database = makeDb();
    database.createDataset({ name: 'qa', cases: [{ input: 'q' }] });
    expect(() => database.createDataset({ name: 'qa', cases: [{ input: 'q2' }] })).toThrow(
      /already exists/,
    );
    const replaced = database.createDataset(
      { name: 'qa', cases: [{ key: 'new', input: 'q2' }] },
      { replace: true },
    );
    expect(replaced.cases?.[0]?.key).toBe('new');
  });

  it('rejects duplicate case keys', () => {
    const database = makeDb();
    expect(() =>
      database.createDataset({
        name: 'qa',
        cases: [
          { key: 'same', input: 1 },
          { key: 'same', input: 2 },
        ],
      }),
    ).toThrow(/Duplicate dataset case key/);
  });
});
