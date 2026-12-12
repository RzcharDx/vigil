import { describe, expect, it, vi } from 'vitest';
import {
  aggregateScores,
  parseJudgeVerdict,
  scoreDeterministic,
  scoreOutput,
} from '../src/core/scorers.js';

describe('deterministic scorers', () => {
  it('exact match trims and ignores case by default', () => {
    expect(scoreDeterministic({ type: 'exact_match' }, ' Paris ', 'paris').passed).toBe(true);
  });

  it('exact match can be case-sensitive', () => {
    expect(
      scoreDeterministic({ type: 'exact_match', caseSensitive: true }, 'Paris', 'paris').passed,
    ).toBe(false);
  });

  it('exact match can disable trimming', () => {
    expect(scoreDeterministic({ type: 'exact_match', trim: false }, ' Paris', 'Paris').passed).toBe(
      false,
    );
  });

  it('contains scores partial fragment coverage', () => {
    const result = scoreDeterministic(
      { type: 'contains', values: ['alpha', 'beta', 'gamma'] },
      'alpha and gamma',
      null,
    );
    expect(result.score).toBeCloseTo(2 / 3);
    expect(result.passed).toBe(false);
  });

  it('contains supports any mode', () => {
    expect(
      scoreDeterministic({ type: 'contains', values: ['alpha', 'beta'], mode: 'any' }, 'beta', null)
        .passed,
    ).toBe(true);
  });

  it('regex passes and fails', () => {
    expect(
      scoreDeterministic({ type: 'regex', pattern: '^INV-\\d+$' }, 'INV-42', null).passed,
    ).toBe(true);
    expect(
      scoreDeterministic({ type: 'regex', pattern: '^INV-\\d+$' }, 'invoice 42', null).passed,
    ).toBe(false);
  });

  it('regex reports invalid patterns instead of throwing', () => {
    expect(scoreDeterministic({ type: 'regex', pattern: '[' }, 'x', null).reason).toMatch(
      /Invalid regex/,
    );
  });

  it('JSON scorer accepts a structural subset', () => {
    const result = scoreDeterministic(
      { type: 'json' },
      '{"answer":"yes","confidence":0.9,"extra":true}',
      { answer: 'yes' },
    );
    expect(result.passed).toBe(true);
  });

  it('JSON scorer checks required paths and types', () => {
    const result = scoreDeterministic(
      {
        type: 'json',
        requiredPaths: ['items.0.id'],
        types: { total: 'number', items: 'array' },
      },
      { items: [{ id: 'a' }], total: 3 },
      null,
    );
    expect(result.score).toBe(1);
  });

  it('JSON scorer gives partial credit', () => {
    const result = scoreDeterministic(
      { type: 'json', requiredPaths: ['a', 'missing'] },
      '{"a":1}',
      null,
    );
    expect(result.score).toBe(0.5);
  });

  it('JSON scorer rejects malformed JSON', () => {
    expect(scoreDeterministic({ type: 'json' }, '{nope', null).score).toBe(0);
  });

  it('numeric scorer uses absolute tolerance', () => {
    expect(scoreDeterministic({ type: 'numeric', tolerance: 0.1 }, 'total: 10.05', 10).passed).toBe(
      true,
    );
  });

  it('numeric scorer uses relative tolerance', () => {
    expect(scoreDeterministic({ type: 'numeric', relativeTolerance: 0.05 }, 104, 100).passed).toBe(
      true,
    );
  });

  it('numeric scorer fails outside tolerance with partial credit', () => {
    const result = scoreDeterministic({ type: 'numeric', tolerance: 1 }, 80, 100);
    expect(result.passed).toBe(false);
    expect(result.score).toBeCloseTo(0.8);
  });

  it('numeric scorer handles missing numbers', () => {
    expect(scoreDeterministic({ type: 'numeric' }, 'no number', 4).score).toBe(0);
  });

  it('latency budget passes within budget', () => {
    expect(
      scoreDeterministic({ type: 'latency_budget', maxMs: 1000 }, 'ok', null, { latencyMs: 800 })
        .passed,
    ).toBe(true);
  });

  it('latency budget scales down over budget', () => {
    const result = scoreDeterministic({ type: 'latency_budget', maxMs: 1000 }, 'ok', null, {
      latencyMs: 2000,
    });
    expect(result.score).toBe(0.5);
  });

  it('cost budget passes and fails', () => {
    expect(
      scoreDeterministic({ type: 'cost_budget', maxUsd: 0.01 }, 'ok', null, { costUsd: 0.005 })
        .passed,
    ).toBe(true);
    expect(
      scoreDeterministic({ type: 'cost_budget', maxUsd: 0.01 }, 'ok', null, { costUsd: 0.02 })
        .score,
    ).toBe(0.5);
  });

  it('budget scorers require a budget', () => {
    expect(scoreDeterministic({ type: 'latency_budget' }, 'ok', null).reason).toMatch(/requires/);
    expect(scoreDeterministic({ type: 'cost_budget' }, 'ok', null).reason).toMatch(/requires/);
  });

  it('aggregates weighted scores and requires every scorer to pass', () => {
    const aggregate = aggregateScores([
      { type: 'contains', score: 1, passed: true, threshold: 1, weight: 3, reason: '' },
      { type: 'regex', score: 0, passed: false, threshold: 1, weight: 1, reason: '' },
    ]);
    expect(aggregate.score).toBe(0.75);
    expect(aggregate.passed).toBe(false);
  });

  it('aggregates an empty score list as failure', () => {
    expect(aggregateScores([])).toEqual({ score: 0, passed: false });
  });
});

describe('LLM judge scorer', () => {
  it('uses an injected judge', async () => {
    const judge = vi.fn(async () => ({ score: 0.9, reason: 'Grounded and complete' }));
    const result = await scoreOutput(
      { type: 'llm_judge', criteria: 'grounded' },
      'answer',
      'expected',
      {
        input: 'question',
        judge,
      },
    );
    expect(result.passed).toBe(true);
    expect(judge).toHaveBeenCalledOnce();
  });

  it('fails clearly when no judge is configured', async () => {
    const result = await scoreOutput({ type: 'llm_judge' }, 'answer', 'expected');
    expect(result.reason).toMatch(/not configured/);
  });

  it('turns judge errors into a failed score', async () => {
    const result = await scoreOutput({ type: 'llm_judge' }, 'answer', 'expected', {
      judge: async () => {
        throw new Error('offline');
      },
    });
    expect(result.reason).toMatch(/offline/);
  });

  it('parses JSON judge verdicts', () => {
    expect(parseJudgeVerdict('{"score":0.8,"reason":"good"}')).toEqual({
      score: 0.8,
      reason: 'good',
    });
  });

  it('parses percentage judge verdicts', () => {
    expect(parseJudgeVerdict('Score: 85').score).toBe(0.85);
  });

  it('rejects judge verdicts without a score', () => {
    expect(() => parseJudgeVerdict('looks fine')).toThrow(/did not contain/);
  });
});
