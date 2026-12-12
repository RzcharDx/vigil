import { describe, expect, it } from 'vitest';
import { latencySummary, mean, percentile } from '../src/core/analytics.js';
import {
  parseDatasetCases,
  parseEvalRunInput,
  parseIngestPayload,
  parseScorers,
  parseTimestamp,
} from '../src/core/validation.js';

describe('analytics math', () => {
  it('percentile handles empty and single-value inputs', () => {
    expect(percentile([], 0.95)).toBe(0);
    expect(percentile([42], 0.99)).toBe(42);
  });

  it.each([
    [0, 10],
    [0.5, 30],
    [0.95, 48],
    [0.99, 49.6],
    [1, 50],
  ])('percentile q=%s interpolates', (quantile, expected) => {
    expect(percentile([50, 10, 40, 20, 30], quantile)).toBeCloseTo(expected);
  });

  it('percentile rejects invalid quantiles', () => {
    expect(() => percentile([1], 1.1)).toThrow(RangeError);
  });

  it('mean and latency summary are stable', () => {
    expect(mean([])).toBe(0);
    expect(latencySummary([100, 200, 300])).toMatchObject({ mean: 200, p50: 200, max: 300 });
  });
});

describe('validation', () => {
  it('parses nested trace ingestion', () => {
    const payload = parseIngestPayload({
      traces: [{ name: 'agent', spans: [{ name: 'llm', type: 'llm', model: 'gpt-4o' }] }],
    });
    expect(payload.traces[0]?.spans?.[0]?.type).toBe('llm');
  });

  it('parses standalone spans', () => {
    expect(parseIngestPayload({ spans: [{ name: 'tool', type: 'tool' }] }).spans).toHaveLength(1);
  });

  it('rejects empty ingestion', () => {
    expect(() => parseIngestPayload({})).toThrow(/at least one/);
  });

  it('rejects unknown span types', () => {
    expect(() => parseIngestPayload({ spans: [{ name: 'x', type: 'database' }] })).toThrow(
      /must be one of/,
    );
  });

  it('rejects negative tokens and costs', () => {
    expect(() => parseIngestPayload({ spans: [{ name: 'x', promptTokens: -1 }] })).toThrow(
      /at least 0/,
    );
    expect(() => parseIngestPayload({ spans: [{ name: 'x', costUsd: -1 }] })).toThrow(/at least 0/);
  });

  it('rejects fractional token counts', () => {
    expect(() => parseIngestPayload({ spans: [{ name: 'x', promptTokens: 1.5 }] })).toThrow(
      /integer/,
    );
  });

  it('rejects endedAt before startedAt', () => {
    expect(() =>
      parseIngestPayload({
        spans: [{ name: 'x', startedAt: '2026-01-02T00:00:00Z', endedAt: '2026-01-01T00:00:00Z' }],
      }),
    ).toThrow(/cannot be before/);
  });

  it('parses epoch seconds and milliseconds', () => {
    expect(parseTimestamp(1_700_000_000, 't')).toBe(1_700_000_000_000);
    expect(parseTimestamp(1_700_000_000_000, 't')).toBe(1_700_000_000_000);
  });

  it('rejects invalid timestamps', () => {
    expect(() => parseTimestamp('not-a-date', 't')).toThrow(/ISO timestamp/);
  });

  it('deduplicates tags', () => {
    const payload = parseIngestPayload({ traces: [{ name: 'x', tags: ['a', 'a', ' b '] }] });
    expect(payload.traces[0]?.tags).toEqual(['a', 'b']);
  });

  it('validates scorer types', () => {
    expect(parseScorers([{ type: 'contains' }])).toHaveLength(1);
    expect(() => parseScorers([{ type: 'vibes' }])).toThrow(/not a supported scorer/);
  });

  it('requires dataset case input', () => {
    expect(() => parseDatasetCases([{ expected: 'x' }])).toThrow(/input is required/);
  });

  it('requires a dataset for eval runs', () => {
    expect(() => parseEvalRunInput({ mode: 'recorded' })).toThrow(/datasetId or datasetName/);
  });

  it('rejects unknown eval modes', () => {
    expect(() => parseEvalRunInput({ datasetName: 'x', mode: 'magic' })).toThrow(
      /recorded or live/,
    );
  });
});
