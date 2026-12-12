import { afterEach, describe, expect, it } from 'vitest';
import { seedDatabase } from '../src/seed.js';
import { VigilDatabase } from '../src/storage/database.js';

let db: VigilDatabase | undefined;
afterEach(() => {
  db?.close();
  db = undefined;
});

describe('seedDatabase', () => {
  it('creates a week of demo traces, prompts, dataset, and eval runs', async () => {
    db = new VigilDatabase(':memory:');
    const now = Date.parse('2026-12-11T08:00:00Z');
    const result = await seedDatabase(db, { now });
    expect(result).toMatchObject({
      skipped: false,
      traces: 168,
      spans: 700,
      prompts: 7,
      datasets: 1,
      evalRuns: 2,
    });
    const traces = db.listTraces({ limit: 200 }).items;
    expect(Date.parse(traces[0]!.startedAt)).toBeLessThanOrEqual(now);
    expect(Date.parse(traces.at(-1)!.startedAt)).toBeGreaterThan(now - 8 * 24 * 60 * 60 * 1000);
    expect(new Set(traces.flatMap((trace) => trace.models)).size).toBeGreaterThan(3);
    expect(traces.some((trace) => trace.status === 'error')).toBe(true);
  });

  it('is idempotent without force and reseeds with force', async () => {
    db = new VigilDatabase(':memory:');
    await seedDatabase(db, { now: Date.parse('2026-12-11T08:00:00Z') });
    expect((await seedDatabase(db)).skipped).toBe(true);
    const forced = await seedDatabase(db, {
      force: true,
      now: Date.parse('2026-12-11T08:00:00Z'),
    });
    expect(forced.skipped).toBe(false);
    expect(forced.traces).toBe(168);
  });

  it('seeds comparable eval runs with improvements and a regression case', async () => {
    db = new VigilDatabase(':memory:');
    await seedDatabase(db, { now: Date.parse('2026-12-11T08:00:00Z') });
    const runs = db.listEvalRuns();
    expect(runs).toHaveLength(2);
    const candidate = runs.find((run) => run.name.includes('v3'))!;
    const baseline = runs.find((run) => run.name.includes('v2'))!;
    const comparison = db.compareEvalRuns(baseline.id, candidate.id);
    expect(comparison.regression).toBe(false);
    expect(comparison.improved.length).toBeGreaterThan(0);
    expect(comparison.regressed.length).toBeGreaterThan(0);
  });
});
