import { afterEach, describe, expect, it, vi } from 'vitest';
import { runEvaluation } from '../src/core/evals.js';
import { VigilDatabase } from '../src/storage/database.js';

let db: VigilDatabase | undefined;
afterEach(() => {
  db?.close();
  db = undefined;
});

function setup(): VigilDatabase {
  db = new VigilDatabase(':memory:');
  db.createPrompt({ name: 'qa', template: 'Question: {{question}}' });
  db.createDataset({
    name: 'qa-set',
    cases: [
      { key: 'capital', input: { question: 'Capital of France?' }, expected: 'Paris' },
      { key: 'sum', input: { question: '2+2?' }, expected: '4' },
      { key: 'color', input: { question: 'Sky color?' }, expected: 'blue' },
    ],
  });
  return db;
}

describe('recorded evaluations', () => {
  it('scores recorded outputs and aggregates the run', async () => {
    const database = setup();
    const { run } = await runEvaluation(database, {
      datasetName: 'qa-set',
      promptName: 'qa',
      model: 'gpt-4o-mini',
      mode: 'recorded',
      recordedOutputs: {
        capital: { output: 'Paris', latencyMs: 100, promptTokens: 100, completionTokens: 10 },
        sum: { output: '4', latencyMs: 90 },
        color: { output: 'green', latencyMs: 80 },
      },
      scorers: [{ type: 'contains' }],
    });
    expect(run.totalCases).toBe(3);
    expect(run.passedCases).toBe(2);
    expect(run.passRate).toBeCloseTo(2 / 3);
    expect(run.results).toHaveLength(3);
    expect(run.totalCostUsd).toBeGreaterThan(0);
  });

  it('accepts raw recorded outputs keyed by index', async () => {
    const database = setup();
    const { run } = await runEvaluation(database, {
      datasetName: 'qa-set',
      mode: 'recorded',
      recordedOutputs: { '0': 'Paris', '1': '4', '2': 'blue' },
      scorers: [{ type: 'exact_match' }],
    });
    expect(run.passRate).toBe(1);
  });

  it('records missing outputs as failed cases', async () => {
    const database = setup();
    const { run } = await runEvaluation(database, {
      datasetName: 'qa-set',
      mode: 'recorded',
      recordedOutputs: { capital: 'Paris' },
      scorers: [{ type: 'contains' }],
    });
    expect(run.passedCases).toBe(1);
    expect(run.results?.find((item) => item.caseKey === 'sum')?.error).toMatch(
      /No recorded output/,
    );
  });

  it('uses case-level scorers over run-level scorers', async () => {
    const database = new VigilDatabase(':memory:');
    db = database;
    database.createDataset({
      name: 'case-scorers',
      cases: [
        {
          key: 'json',
          input: 'x',
          expected: { ok: true },
          scorers: [{ type: 'json' }],
        },
      ],
    });
    const { run } = await runEvaluation(database, {
      datasetName: 'case-scorers',
      mode: 'recorded',
      recordedOutputs: { json: '{"ok":true,"extra":1}' },
      scorers: [{ type: 'exact_match' }],
    });
    expect(run.passRate).toBe(1);
  });

  it('compares runs and flags regressions', async () => {
    const database = setup();
    const baseline = await runEvaluation(database, {
      name: 'baseline',
      datasetName: 'qa-set',
      mode: 'recorded',
      recordedOutputs: { capital: 'Paris', sum: '4', color: 'blue' },
      scorers: [{ type: 'contains' }],
    });
    const candidate = await runEvaluation(database, {
      name: 'candidate',
      datasetName: 'qa-set',
      mode: 'recorded',
      recordedOutputs: { capital: 'Paris', sum: '5', color: 'blue' },
      scorers: [{ type: 'contains' }],
      baselineRunId: baseline.run.id,
    });
    expect(candidate.comparison?.regression).toBe(true);
    expect(candidate.comparison?.regressed.map((item) => item.caseKey)).toEqual(['sum']);
    expect(candidate.comparison?.passRateDelta).toBeCloseTo(-1 / 3);
  });

  it('reports improvements without a regression flag', async () => {
    const database = setup();
    const baseline = await runEvaluation(database, {
      datasetName: 'qa-set',
      mode: 'recorded',
      recordedOutputs: { capital: 'London', sum: '4', color: 'blue' },
      scorers: [{ type: 'contains' }],
    });
    const candidate = await runEvaluation(database, {
      datasetName: 'qa-set',
      mode: 'recorded',
      recordedOutputs: { capital: 'Paris', sum: '4', color: 'blue' },
      scorers: [{ type: 'contains' }],
      baselineRunId: baseline.run.id,
    });
    expect(candidate.comparison?.regression).toBe(false);
    expect(candidate.comparison?.improved).toHaveLength(1);
  });

  it('rejects comparisons across datasets', async () => {
    const database = setup();
    database.createDataset({ name: 'other', cases: [{ key: 'x', input: 'q', expected: 'a' }] });
    const first = await runEvaluation(database, {
      datasetName: 'qa-set',
      mode: 'recorded',
      recordedOutputs: { capital: 'Paris', sum: '4', color: 'blue' },
    });
    const second = await runEvaluation(database, {
      datasetName: 'other',
      mode: 'recorded',
      recordedOutputs: { x: 'a' },
    });
    expect(() => database.compareEvalRuns(first.run.id, second.run.id)).toThrow(/same dataset/);
  });
});

describe('live and judge evaluations with mocked fetch', () => {
  it('requires endpoint configuration for live mode', async () => {
    const database = setup();
    await expect(
      runEvaluation(
        database,
        { datasetName: 'qa-set', mode: 'live' },
        { environment: { evalEndpoint: {}, judgeEndpoint: {} } },
      ),
    ).rejects.toThrow(/Live eval requires/);
  });

  it('runs live cases through an OpenAI-compatible endpoint', async () => {
    const database = setup();
    const answers = ['Paris', '4', 'blue'];
    const fetchFn = vi.fn(async () => {
      const content = answers.shift()!;
      return new Response(
        JSON.stringify({
          model: 'mock-model',
          choices: [{ message: { content } }],
          usage: { prompt_tokens: 10, completion_tokens: 2 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    const { run } = await runEvaluation(
      database,
      { datasetName: 'qa-set', promptName: 'qa', mode: 'live', scorers: [{ type: 'contains' }] },
      {
        environment: {
          evalEndpoint: { baseUrl: 'https://example.test/v1', apiKey: 'test', model: 'mock-model' },
          judgeEndpoint: {},
        },
        fetchFn: fetchFn as typeof fetch,
      },
    );
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(run.passRate).toBe(1);
    expect(run.results?.[0]?.promptTokens).toBe(10);
  });

  it('records endpoint failures per case', async () => {
    const database = setup();
    const fetchFn = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { message: 'rate limited' } }), { status: 429 }),
    );
    const { run } = await runEvaluation(
      database,
      { datasetName: 'qa-set', mode: 'live' },
      {
        environment: {
          evalEndpoint: { baseUrl: 'https://example.test/v1', model: 'mock' },
          judgeEndpoint: {},
        },
        fetchFn: fetchFn as typeof fetch,
      },
    );
    expect(run.passRate).toBe(0);
    expect(run.results?.[0]?.error).toMatch(/rate limited/);
  });

  it('scores recorded outputs with a mocked judge endpoint', async () => {
    const database = setup();
    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"score":0.9,"reason":"correct"}' } }],
            usage: { prompt_tokens: 5, completion_tokens: 5 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    const { run } = await runEvaluation(
      database,
      {
        datasetName: 'qa-set',
        mode: 'recorded',
        recordedOutputs: { capital: 'Paris', sum: '4', color: 'blue' },
        scorers: [{ type: 'llm_judge', criteria: 'correctness' }],
      },
      {
        environment: {
          evalEndpoint: {},
          judgeEndpoint: { baseUrl: 'https://judge.test/v1', model: 'judge-model' },
        },
        fetchFn: fetchFn as typeof fetch,
      },
    );
    expect(run.passRate).toBe(1);
    expect(run.meanScore).toBeCloseTo(0.9);
  });
});
