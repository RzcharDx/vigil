export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type SpanType = 'llm' | 'tool' | 'retrieval' | 'chain' | 'custom';
export type SpanStatus = 'ok' | 'error';
export type TraceStatus = 'ok' | 'error';

export interface PromptReference {
  name: string;
  version?: number;
}

export interface TraceInput {
  id?: string;
  name: string;
  status?: TraceStatus;
  startedAt?: string | number;
  endedAt?: string | number;
  durationMs?: number;
  input?: JsonValue;
  output?: JsonValue;
  tags?: string[];
  metadata?: Record<string, JsonValue>;
  prompt?: PromptReference;
  promptName?: string;
  promptVersion?: number;
  spans?: SpanInput[];
}

export interface SpanInput {
  id?: string;
  traceId?: string;
  parentSpanId?: string | null;
  name: string;
  type?: SpanType;
  model?: string;
  provider?: string;
  input?: JsonValue;
  output?: JsonValue;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  costUsd?: number;
  latencyMs?: number;
  status?: SpanStatus;
  error?: string;
  tags?: string[];
  metadata?: Record<string, JsonValue>;
  startedAt?: string | number;
  endedAt?: string | number;
  prompt?: PromptReference;
  promptName?: string;
  promptVersion?: number;
}

export interface TraceRecord {
  id: string;
  name: string;
  status: TraceStatus;
  startedAt: string;
  endedAt: string | null;
  durationMs: number;
  input: JsonValue;
  output: JsonValue;
  tags: string[];
  metadata: Record<string, JsonValue>;
  promptName: string | null;
  promptVersion: number | null;
  spanCount: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  models: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SpanRecord {
  id: string;
  traceId: string;
  parentSpanId: string | null;
  name: string;
  type: SpanType;
  model: string | null;
  provider: string | null;
  input: JsonValue;
  output: JsonValue;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  latencyMs: number;
  status: SpanStatus;
  error: string | null;
  tags: string[];
  metadata: Record<string, JsonValue>;
  startedAt: string;
  endedAt: string | null;
  promptName: string | null;
  promptVersion: number | null;
}

export interface TraceDetail extends TraceRecord {
  spans: SpanRecord[];
}

export interface TraceFilters {
  from?: string;
  to?: string;
  model?: string;
  status?: TraceStatus;
  tag?: string;
  minCostUsd?: number;
  maxCostUsd?: number;
  minLatencyMs?: number;
  maxLatencyMs?: number;
  query?: string;
  limit?: number;
  offset?: number;
}

export interface PromptRecord {
  name: string;
  version: number;
  template: string;
  variables: string[];
  metadata: Record<string, JsonValue>;
  createdAt: string;
}

export interface DatasetCaseInput {
  id?: string;
  key?: string;
  input: JsonValue;
  expected?: JsonValue;
  metadata?: Record<string, JsonValue>;
  scorers?: ScorerConfig[];
}

export interface DatasetCaseRecord {
  id: string;
  datasetId: string;
  key: string;
  input: JsonValue;
  expected: JsonValue;
  metadata: Record<string, JsonValue>;
  scorers: ScorerConfig[];
  position: number;
}

export interface DatasetRecord {
  id: string;
  name: string;
  description: string;
  caseCount: number;
  createdAt: string;
  updatedAt: string;
  cases?: DatasetCaseRecord[];
}

export type ScorerType =
  | 'exact_match'
  | 'contains'
  | 'regex'
  | 'json'
  | 'numeric'
  | 'latency_budget'
  | 'cost_budget'
  | 'llm_judge';

export interface ScorerConfig {
  type: ScorerType;
  threshold?: number;
  weight?: number;
  value?: JsonValue;
  values?: string[];
  pattern?: string;
  flags?: string;
  caseSensitive?: boolean;
  trim?: boolean;
  mode?: 'all' | 'any';
  requiredPaths?: string[];
  types?: Record<string, string>;
  tolerance?: number;
  relativeTolerance?: number;
  maxMs?: number;
  maxUsd?: number;
  criteria?: string;
}

export interface ScoreResult {
  type: ScorerType;
  score: number;
  passed: boolean;
  threshold: number;
  weight: number;
  reason: string;
  details?: Record<string, JsonValue>;
}

export interface RecordedOutput {
  output: JsonValue;
  latencyMs?: number;
  costUsd?: number;
  promptTokens?: number;
  completionTokens?: number;
  error?: string;
}

export interface EvalRunInput {
  name?: string;
  datasetId?: string;
  datasetName?: string;
  promptName?: string;
  promptVersion?: number;
  model?: string;
  provider?: string;
  mode?: 'recorded' | 'live';
  recordedOutputs?: Record<string, JsonValue | RecordedOutput>;
  scorers?: ScorerConfig[];
  baselineRunId?: string;
  judge?: {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    criteria?: string;
  };
  metadata?: Record<string, JsonValue>;
}

export interface EvalResultRecord {
  id: string;
  runId: string;
  caseId: string;
  caseKey: string;
  output: JsonValue;
  scores: ScoreResult[];
  score: number;
  passed: boolean;
  latencyMs: number;
  costUsd: number;
  promptTokens: number;
  completionTokens: number;
  error: string | null;
}

export interface EvalRunRecord {
  id: string;
  datasetId: string;
  datasetName: string;
  name: string;
  promptName: string | null;
  promptVersion: number | null;
  model: string | null;
  provider: string | null;
  mode: 'recorded' | 'live';
  status: 'completed' | 'failed';
  config: Record<string, JsonValue>;
  totalCases: number;
  passedCases: number;
  passRate: number;
  meanScore: number;
  totalCostUsd: number;
  totalLatencyMs: number;
  startedAt: string;
  completedAt: string;
  error: string | null;
  results?: EvalResultRecord[];
}

export interface EvalComparison {
  baseline: Pick<EvalRunRecord, 'id' | 'name' | 'passRate' | 'meanScore' | 'totalCostUsd'>;
  candidate: Pick<EvalRunRecord, 'id' | 'name' | 'passRate' | 'meanScore' | 'totalCostUsd'>;
  passRateDelta: number;
  meanScoreDelta: number;
  costDeltaUsd: number;
  regression: boolean;
  improved: Array<{
    caseId: string;
    caseKey: string;
    baselineScore: number;
    candidateScore: number;
  }>;
  regressed: Array<{
    caseId: string;
    caseKey: string;
    baselineScore: number;
    candidateScore: number;
  }>;
  unchanged: Array<{
    caseId: string;
    caseKey: string;
    baselineScore: number;
    candidateScore: number;
  }>;
}

export interface AnalyticsSummary {
  traceCount: number;
  spanCount: number;
  errorCount: number;
  errorRate: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  latencyMs: {
    mean: number;
    p50: number;
    p95: number;
    p99: number;
    max: number;
  };
}

export interface AnalyticsGroup extends AnalyticsSummary {
  key: string;
}

export interface AnalyticsResponse {
  summary: AnalyticsSummary;
  groupBy: 'model' | 'day' | 'tag' | null;
  groups: AnalyticsGroup[];
  series: Array<{
    date: string;
    traceCount: number;
    errorCount: number;
    costUsd: number;
    totalTokens: number;
    p95LatencyMs: number;
  }>;
}

export class ValidationError extends Error {
  readonly status = 400;
  readonly code = 'validation_error';
  readonly details?: unknown;

  constructor(message: string, details?: unknown) {
    super(message);
    this.name = 'ValidationError';
    this.details = details;
  }
}

export class NotFoundError extends Error {
  readonly status = 404;
  readonly code = 'not_found';

  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}
