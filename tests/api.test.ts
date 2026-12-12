import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createVigilServer, type VigilServer } from '../src/server/app.js';
import { VigilDatabase } from '../src/storage/database.js';

let app: VigilServer;
let base: string;

beforeEach(async () => {
  app = createVigilServer({ db: new VigilDatabase(':memory:') });
  const { url } = await app.listen(0, '127.0.0.1');
  base = url;
});

afterEach(async () => {
  await app.close();
  app.db.close();
});

async function json(path: string, init?: RequestInit): Promise<{ status: number; body: never }> {
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  });
  return { status: response.status, body: (await response.json()) as never };
}

describe('HTTP API', () => {
  it('serves health and dashboard', async () => {
    const health = await json('/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ status: 'ok', service: 'vigil' });
    const dashboard = await fetch(`${base}/`);
    expect(dashboard.status).toBe(200);
    expect(await dashboard.text()).toContain('Vigil');
  });

  it('ingests and reads a trace', async () => {
    const created = await json('/v1/ingest', {
      method: 'POST',
      body: JSON.stringify({
        traces: [
          {
            id: 'trace-1',
            name: 'agent',
            spans: [
              {
                id: 'span-1',
                name: 'llm',
                type: 'llm',
                model: 'gpt-4o-mini',
                promptTokens: 100,
                completionTokens: 50,
                latencyMs: 200,
              },
            ],
          },
        ],
      }),
    });
    expect(created.status).toBe(202);
    const detail = await json('/v1/traces/trace-1');
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ id: 'trace-1', spanCount: 1, totalTokens: 150 });
  });

  it('accepts trace and span convenience endpoints', async () => {
    expect(
      (await json('/v1/traces', { method: 'POST', body: JSON.stringify({ id: 't', name: 'x' }) }))
        .status,
    ).toBe(202);
    expect(
      (
        await json('/v1/spans', {
          method: 'POST',
          body: JSON.stringify({ traceId: 't', name: 'tool', type: 'tool' }),
        })
      ).status,
    ).toBe(202);
  });

  it('returns clear validation errors', async () => {
    const result = await json('/v1/ingest', {
      method: 'POST',
      body: JSON.stringify({ spans: [{ type: 'llm' }] }),
    });
    expect(result.status).toBe(400);
    expect(result.body).toMatchObject({ error: { code: 'validation_error' } });
  });

  it('returns 404 for unknown traces and routes', async () => {
    expect((await json('/v1/traces/missing')).status).toBe(404);
    expect((await json('/v1/nope')).status).toBe(404);
  });

  it('filters traces and returns analytics', async () => {
    await json('/v1/ingest', {
      method: 'POST',
      body: JSON.stringify({
        traces: [
          {
            id: 'a',
            name: 'support',
            tags: ['prod'],
            spans: [{ name: 'llm', type: 'llm', model: 'gpt-4o', latencyMs: 100 }],
          },
        ],
      }),
    });
    const traces = await json('/v1/traces?tag=prod&model=gpt-4o');
    expect(traces.body).toMatchObject({ total: 1 });
    const analytics = await json('/v1/analytics?groupBy=model');
    expect(analytics.body).toMatchObject({ groupBy: 'model' });
  });

  it('rejects invalid analytics groupBy', async () => {
    expect((await json('/v1/analytics?groupBy=planet')).status).toBe(400);
  });

  it('lists and updates pricing', async () => {
    const before = await json('/v1/pricing');
    expect(before.body).toMatchObject({ note: expect.stringContaining('example defaults') });
    const updated = await json('/v1/pricing/local-model', {
      method: 'PUT',
      body: JSON.stringify({ provider: 'local', inputPerMillion: 1, outputPerMillion: 2 }),
    });
    expect(updated.body).toMatchObject({ model: 'local-model', inputPerMillion: 1 });
  });

  it('creates, renders, and diffs prompt versions', async () => {
    await json('/v1/prompts', {
      method: 'POST',
      body: JSON.stringify({ name: 'qa', template: 'Hi {{name}}' }),
    });
    await json('/v1/prompts', {
      method: 'POST',
      body: JSON.stringify({ name: 'qa', template: 'Hello {{name}}\nBe brief.' }),
    });
    const rendered = await json('/v1/prompts/qa/render', {
      method: 'POST',
      body: JSON.stringify({ variables: { name: 'Lin' } }),
    });
    expect(rendered.body).toMatchObject({ version: 2, rendered: 'Hello Lin\nBe brief.' });
    const diff = await json('/v1/prompts/qa/diff?from=1&to=2');
    expect(diff.body).toMatchObject({ added: 2, removed: 1 });
  });

  it('imports and exports datasets', async () => {
    const created = await json('/v1/datasets/import', {
      method: 'POST',
      body: JSON.stringify({
        name: 'qa',
        cases: [{ key: 'one', input: 'q', expected: 'a' }],
      }),
    });
    expect(created.status).toBe(201);
    const exported = await json('/v1/datasets/qa/export');
    expect(exported.body).toMatchObject({ name: 'qa', cases: [{ key: 'one' }] });
  });

  it('runs and compares recorded evals', async () => {
    await json('/v1/datasets', {
      method: 'POST',
      body: JSON.stringify({
        name: 'qa',
        cases: [
          { key: 'one', input: 'q1', expected: 'a' },
          { key: 'two', input: 'q2', expected: 'b' },
        ],
      }),
    });
    const baseline = await json('/v1/evals/runs', {
      method: 'POST',
      body: JSON.stringify({
        datasetName: 'qa',
        mode: 'recorded',
        recordedOutputs: { one: 'a', two: 'x' },
        scorers: [{ type: 'contains' }],
      }),
    });
    const candidate = await json('/v1/evals/runs', {
      method: 'POST',
      body: JSON.stringify({
        datasetName: 'qa',
        mode: 'recorded',
        recordedOutputs: { one: 'a', two: 'b' },
        scorers: [{ type: 'contains' }],
        baselineRunId: (baseline.body as { run: { id: string } }).run.id,
      }),
    });
    expect(candidate.status).toBe(201);
    expect(candidate.body).toMatchObject({
      run: { passRate: 1 },
      comparison: { regression: false },
    });
    const runs = await json('/v1/evals/runs');
    expect(runs.body).toMatchObject({ items: expect.any(Array) });
  });
});

describe('HTTP API auth', () => {
  it('requires a bearer key when configured', async () => {
    await app.close();
    app.db.close();
    app = createVigilServer({ db: new VigilDatabase(':memory:'), apiKey: 'secret' });
    base = (await app.listen(0, '127.0.0.1')).url;
    expect((await json('/v1/traces')).status).toBe(401);
    expect((await json('/v1/traces', { headers: { authorization: 'Bearer secret' } })).status).toBe(
      200,
    );
    expect((await json('/health')).status).toBe(200);
  });
});
