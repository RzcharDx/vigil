import type { JsonValue, ScoreResult, ScorerConfig } from './types.js';

export interface JudgeVerdict {
  score: number;
  reason: string;
}

export interface ScoreContext {
  input?: JsonValue;
  latencyMs?: number;
  costUsd?: number;
  judge?: (request: {
    input: JsonValue;
    output: JsonValue;
    expected: JsonValue;
    criteria: string;
  }) => Promise<JudgeVerdict>;
}

function text(value: JsonValue): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function normalize(value: string, config: ScorerConfig): string {
  let result = config.trim === false ? value : value.trim();
  if (config.caseSensitive !== true) result = result.toLowerCase();
  return result;
}

function result(
  config: ScorerConfig,
  score: number,
  reason: string,
  details?: Record<string, JsonValue>,
): ScoreResult {
  const threshold = config.threshold ?? defaultThreshold(config);
  const bounded = Math.max(0, Math.min(1, score));
  return {
    type: config.type,
    score: bounded,
    passed: bounded >= threshold,
    threshold,
    weight: config.weight ?? 1,
    reason,
    ...(details ? { details } : {}),
  };
}

function defaultThreshold(config: ScorerConfig): number {
  return config.type === 'llm_judge' ? 0.7 : 1;
}

function parseJson(value: JsonValue): JsonValue | undefined {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    return undefined;
  }
}

function getPath(value: JsonValue, path: string): JsonValue | undefined {
  let current: JsonValue | undefined = value;
  for (const part of path.split('.')) {
    if (Array.isArray(current)) {
      const index = Number(part);
      if (!Number.isInteger(index)) return undefined;
      current = current[index];
    } else if (current && typeof current === 'object') {
      current = current[part];
    } else {
      return undefined;
    }
  }
  return current;
}

function isSubset(expected: JsonValue, actual: JsonValue): boolean {
  if (Array.isArray(expected)) {
    return (
      Array.isArray(actual) &&
      expected.length === actual.length &&
      expected.every((item, index) => isSubset(item, actual[index]!))
    );
  }
  if (expected && typeof expected === 'object') {
    if (!actual || typeof actual !== 'object' || Array.isArray(actual)) return false;
    return Object.entries(expected).every(([key, value]) => isSubset(value, actual[key] ?? null));
  }
  return Object.is(expected, actual);
}

function jsonType(value: JsonValue | undefined): string {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function extractNumber(value: JsonValue): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const match = text(value)
    .replace(/,/g, '')
    .match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/i);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

export function scoreDeterministic(
  config: ScorerConfig,
  output: JsonValue,
  expected: JsonValue,
  context: ScoreContext = {},
): ScoreResult {
  switch (config.type) {
    case 'exact_match': {
      const wanted = config.value ?? expected;
      const passed = normalize(text(output), config) === normalize(text(wanted), config);
      return result(
        config,
        passed ? 1 : 0,
        passed ? 'Exact match' : 'Output differs from expected',
      );
    }
    case 'contains': {
      const needles = config.values ?? [text(config.value ?? expected)];
      const haystack = normalize(text(output), config);
      const matches = needles.map((needle) => haystack.includes(normalize(needle, config)));
      const matched = matches.filter(Boolean).length;
      const score = config.mode === 'any' ? (matched > 0 ? 1 : 0) : matched / needles.length;
      return result(config, score, `Matched ${matched}/${needles.length} required fragments`, {
        matched,
        required: needles.length,
      });
    }
    case 'regex': {
      const pattern = config.pattern ?? text(config.value ?? expected);
      try {
        const passed = new RegExp(pattern, config.flags).test(text(output));
        return result(config, passed ? 1 : 0, passed ? 'Regex matched' : 'Regex did not match');
      } catch (error) {
        return result(
          config,
          0,
          `Invalid regex: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    case 'json': {
      const parsed = parseJson(output);
      if (parsed === undefined) return result(config, 0, 'Output is not valid JSON');
      const checks: boolean[] = [];
      const wanted = config.value ?? expected;
      if (wanted !== undefined && wanted !== null) checks.push(isSubset(wanted, parsed));
      for (const path of config.requiredPaths ?? [])
        checks.push(getPath(parsed, path) !== undefined);
      for (const [path, type] of Object.entries(config.types ?? {})) {
        checks.push(jsonType(getPath(parsed, path)) === type);
      }
      if (checks.length === 0) checks.push(true);
      const passedChecks = checks.filter(Boolean).length;
      return result(
        config,
        passedChecks / checks.length,
        `Passed ${passedChecks}/${checks.length} JSON checks`,
        { passedChecks, totalChecks: checks.length },
      );
    }
    case 'numeric': {
      const actual = extractNumber(output);
      const wanted = extractNumber(config.value ?? expected);
      if (actual === null || wanted === null) {
        return result(config, 0, 'Could not extract a number from output or expected value');
      }
      const difference = Math.abs(actual - wanted);
      const allowed = Math.max(
        config.tolerance ?? 0,
        Math.abs(wanted) * (config.relativeTolerance ?? 0),
      );
      const passed = difference <= allowed;
      const score = passed ? 1 : Math.max(0, 1 - difference / Math.max(Math.abs(wanted), 1));
      return result(
        config,
        score,
        passed
          ? `Numeric value within tolerance (${difference} <= ${allowed})`
          : `Numeric value outside tolerance (${difference} > ${allowed})`,
        { actual, expected: wanted, difference, allowed },
      );
    }
    case 'latency_budget': {
      const maxMs = config.maxMs ?? Number(config.value ?? 0);
      const latency = context.latencyMs ?? 0;
      if (!maxMs) return result(config, 0, 'latency_budget requires maxMs');
      const score = latency <= maxMs ? 1 : Math.max(0, maxMs / latency);
      return result(
        config,
        score,
        latency <= maxMs
          ? `Latency ${latency}ms within ${maxMs}ms budget`
          : `Latency ${latency}ms exceeds ${maxMs}ms budget`,
        { latencyMs: latency, maxMs },
      );
    }
    case 'cost_budget': {
      const maxUsd = config.maxUsd ?? Number(config.value ?? 0);
      const cost = context.costUsd ?? 0;
      if (!maxUsd) return result(config, 0, 'cost_budget requires maxUsd');
      const score = cost <= maxUsd ? 1 : Math.max(0, maxUsd / cost);
      return result(
        config,
        score,
        cost <= maxUsd
          ? `Cost $${cost} within $${maxUsd} budget`
          : `Cost $${cost} exceeds $${maxUsd} budget`,
        { costUsd: cost, maxUsd },
      );
    }
    case 'llm_judge':
      return result(config, 0, 'LLM judge was not executed');
  }
}

export async function scoreOutput(
  config: ScorerConfig,
  output: JsonValue,
  expected: JsonValue,
  context: ScoreContext = {},
): Promise<ScoreResult> {
  if (config.type !== 'llm_judge') return scoreDeterministic(config, output, expected, context);
  if (!context.judge) {
    return result(config, 0, 'LLM judge endpoint is not configured');
  }
  try {
    const verdict = await context.judge({
      input: context.input ?? null,
      output,
      expected,
      criteria: config.criteria ?? 'Judge correctness, relevance, and completeness.',
    });
    return result(config, verdict.score, verdict.reason || 'LLM judge verdict');
  } catch (error) {
    return result(
      config,
      0,
      `LLM judge failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function aggregateScores(scores: ScoreResult[]): { score: number; passed: boolean } {
  if (scores.length === 0) return { score: 0, passed: false };
  const totalWeight = scores.reduce((sum, item) => sum + Math.max(0, item.weight), 0);
  if (totalWeight === 0) return { score: 0, passed: false };
  return {
    score:
      scores.reduce((sum, item) => sum + item.score * Math.max(0, item.weight), 0) / totalWeight,
    passed: scores.every((item) => item.passed),
  };
}

export function parseJudgeVerdict(content: string): JudgeVerdict {
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]) as { score?: unknown; reason?: unknown };
      const score = typeof parsed.score === 'number' ? parsed.score : Number(parsed.score);
      if (Number.isFinite(score)) {
        return {
          score: score > 1 ? score / 100 : score,
          reason: typeof parsed.reason === 'string' ? parsed.reason : 'LLM judge verdict',
        };
      }
    } catch {
      // Fall through to the numeric parser below.
    }
  }
  const number = extractNumber(content);
  if (number === null) throw new Error('Judge response did not contain a score');
  return { score: number > 1 ? number / 100 : number, reason: content.trim().slice(0, 500) };
}
