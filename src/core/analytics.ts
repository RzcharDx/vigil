export function percentile(values: number[], quantile: number): number {
  if (values.length === 0) return 0;
  if (quantile < 0 || quantile > 1) throw new RangeError('quantile must be between 0 and 1');
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0]!;
  const position = (sorted.length - 1) * quantile;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower]!;
  const weight = position - lower;
  return sorted[lower]! * (1 - weight) + sorted[upper]! * weight;
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function latencySummary(values: number[]): {
  mean: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
} {
  return {
    mean: round(mean(values)),
    p50: round(percentile(values, 0.5)),
    p95: round(percentile(values, 0.95)),
    p99: round(percentile(values, 0.99)),
    max: values.length ? Math.max(...values) : 0,
  };
}

export function round(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
