import { randomUUID } from 'node:crypto';
import {
  ValidationError,
  type DatasetCaseInput,
  type EvalRunInput,
  type JsonValue,
  type ScorerConfig,
  type SpanInput,
  type SpanType,
  type TraceInput,
} from './types.js';

const SPAN_TYPES = new Set<SpanType>(['llm', 'tool', 'retrieval', 'chain', 'custom']);
const SCORER_TYPES = new Set([
  'exact_match',
  'contains',
  'regex',
  'json',
  'numeric',
  'latency_budget',
  'cost_budget',
  'llm_judge',
]);

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 24)}`;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function assertRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new ValidationError(`${label} must be a JSON object`);
  return value;
}

export function optionalString(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new ValidationError(`${label} must be a string`);
  return value;
}

export function requiredString(value: unknown, label: string): string {
  const result = optionalString(value, label)?.trim();
  if (!result) throw new ValidationError(`${label} is required`);
  return result;
}

export function optionalNumber(
  value: unknown,
  label: string,
  options: { min?: number; integer?: boolean } = {},
): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ValidationError(`${label} must be a finite number`);
  }
  if (options.integer && !Number.isInteger(value)) {
    throw new ValidationError(`${label} must be an integer`);
  }
  if (options.min !== undefined && value < options.min) {
    throw new ValidationError(`${label} must be at least ${options.min}`);
  }
  return value;
}

export function parseTimestamp(value: unknown, label: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      throw new ValidationError(`${label} must be a valid timestamp`);
    }
    // Accept seconds as a convenience; values before 2001 in milliseconds are
    // not useful trace timestamps, while current epoch seconds are ~1.7e9.
    return value < 10_000_000_000 ? Math.round(value * 1000) : Math.round(value);
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isNaN(parsed)) throw new ValidationError(`${label} must be an ISO timestamp`);
    return parsed;
  }
  throw new ValidationError(`${label} must be an ISO timestamp or epoch number`);
}

export function parseTags(value: unknown, label = 'tags'): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new ValidationError(`${label} must be an array of strings`);
  }
  return [...new Set(value.map((item) => item.trim()).filter(Boolean))];
}

export function parseMetadata(value: unknown, label = 'metadata'): Record<string, JsonValue> {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) throw new ValidationError(`${label} must be a JSON object`);
  return value as Record<string, JsonValue>;
}

function parsePromptReference(record: Record<string, unknown>): {
  promptName?: string;
  promptVersion?: number;
} {
  let promptName = optionalString(record.promptName, 'promptName');
  let promptVersion = optionalNumber(record.promptVersion, 'promptVersion', {
    min: 1,
    integer: true,
  });
  if (record.prompt !== undefined) {
    const prompt = assertRecord(record.prompt, 'prompt');
    promptName = requiredString(prompt.name, 'prompt.name');
    promptVersion = optionalNumber(prompt.version, 'prompt.version', { min: 1, integer: true });
  }
  return { promptName, promptVersion };
}

export function parseSpanInput(value: unknown, index = 0): SpanInput {
  const record = assertRecord(value, `spans[${index}]`);
  const typeValue = optionalString(record.type, `spans[${index}].type`) ?? 'custom';
  if (!SPAN_TYPES.has(typeValue as SpanType)) {
    throw new ValidationError(`spans[${index}].type must be one of ${[...SPAN_TYPES].join(', ')}`);
  }
  const status = optionalString(record.status, `spans[${index}].status`) ?? 'ok';
  if (status !== 'ok' && status !== 'error') {
    throw new ValidationError(`spans[${index}].status must be ok or error`);
  }
  const startedAt = parseTimestamp(record.startedAt, `spans[${index}].startedAt`);
  const endedAt = parseTimestamp(record.endedAt, `spans[${index}].endedAt`);
  if (startedAt !== undefined && endedAt !== undefined && endedAt < startedAt) {
    throw new ValidationError(`spans[${index}].endedAt cannot be before startedAt`);
  }
  return {
    id: optionalString(record.id, `spans[${index}].id`),
    traceId: optionalString(record.traceId, `spans[${index}].traceId`),
    parentSpanId:
      record.parentSpanId === null
        ? null
        : optionalString(record.parentSpanId, `spans[${index}].parentSpanId`),
    name: requiredString(record.name, `spans[${index}].name`),
    type: typeValue as SpanType,
    model: optionalString(record.model, `spans[${index}].model`),
    provider: optionalString(record.provider, `spans[${index}].provider`),
    input: record.input as JsonValue,
    output: record.output as JsonValue,
    promptTokens: optionalNumber(record.promptTokens, `spans[${index}].promptTokens`, {
      min: 0,
      integer: true,
    }),
    completionTokens: optionalNumber(record.completionTokens, `spans[${index}].completionTokens`, {
      min: 0,
      integer: true,
    }),
    totalTokens: optionalNumber(record.totalTokens, `spans[${index}].totalTokens`, {
      min: 0,
      integer: true,
    }),
    costUsd: optionalNumber(record.costUsd, `spans[${index}].costUsd`, { min: 0 }),
    latencyMs: optionalNumber(record.latencyMs, `spans[${index}].latencyMs`, { min: 0 }),
    status,
    error: optionalString(record.error, `spans[${index}].error`),
    tags: parseTags(record.tags, `spans[${index}].tags`),
    metadata: parseMetadata(record.metadata, `spans[${index}].metadata`),
    startedAt,
    endedAt,
    ...parsePromptReference(record),
  };
}

export function parseTraceInput(value: unknown, index = 0): TraceInput {
  const record = assertRecord(value, `traces[${index}]`);
  const status = optionalString(record.status, `traces[${index}].status`);
  if (status !== undefined && status !== 'ok' && status !== 'error') {
    throw new ValidationError(`traces[${index}].status must be ok or error`);
  }
  const startedAt = parseTimestamp(record.startedAt, `traces[${index}].startedAt`);
  const endedAt = parseTimestamp(record.endedAt, `traces[${index}].endedAt`);
  if (startedAt !== undefined && endedAt !== undefined && endedAt < startedAt) {
    throw new ValidationError(`traces[${index}].endedAt cannot be before startedAt`);
  }
  const spans = record.spans;
  if (spans !== undefined && !Array.isArray(spans)) {
    throw new ValidationError(`traces[${index}].spans must be an array`);
  }
  return {
    id: optionalString(record.id, `traces[${index}].id`),
    name: requiredString(record.name, `traces[${index}].name`),
    status,
    startedAt,
    endedAt,
    durationMs: optionalNumber(record.durationMs, `traces[${index}].durationMs`, { min: 0 }),
    input: record.input as JsonValue,
    output: record.output as JsonValue,
    tags: parseTags(record.tags, `traces[${index}].tags`),
    metadata: parseMetadata(record.metadata, `traces[${index}].metadata`),
    ...parsePromptReference(record),
    spans: spans?.map((span, spanIndex) => parseSpanInput(span, spanIndex)),
  };
}

export interface IngestPayload {
  traces: TraceInput[];
  spans: SpanInput[];
}

export function parseIngestPayload(value: unknown): IngestPayload {
  const record = assertRecord(value, 'body');
  const tracesValue = record.traces;
  const spansValue = record.spans;
  if (tracesValue !== undefined && !Array.isArray(tracesValue)) {
    throw new ValidationError('traces must be an array');
  }
  if (spansValue !== undefined && !Array.isArray(spansValue)) {
    throw new ValidationError('spans must be an array');
  }
  const traces = (tracesValue ?? []).map((trace, index) => parseTraceInput(trace, index));
  const spans = (spansValue ?? []).map((span, index) => parseSpanInput(span, index));
  if (traces.length === 0 && spans.length === 0) {
    throw new ValidationError('body must contain at least one trace or span');
  }
  if (traces.length + spans.length > 1000) {
    throw new ValidationError('ingest batch is limited to 1000 traces/spans');
  }
  return { traces, spans };
}

export function parseScorers(value: unknown, label = 'scorers'): ScorerConfig[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ValidationError(`${label} must be an array`);
  return value.map((item, index) => {
    const record = assertRecord(item, `${label}[${index}]`);
    const type = requiredString(record.type, `${label}[${index}].type`);
    if (!SCORER_TYPES.has(type)) {
      throw new ValidationError(`${label}[${index}].type is not a supported scorer`);
    }
    return record as unknown as ScorerConfig;
  });
}

export function parseDatasetCases(value: unknown): DatasetCaseInput[] {
  if (!Array.isArray(value)) throw new ValidationError('cases must be an array');
  if (value.length === 0) throw new ValidationError('cases must contain at least one case');
  if (value.length > 1000) throw new ValidationError('datasets are limited to 1000 cases');
  return value.map((item, index) => {
    const record = assertRecord(item, `cases[${index}]`);
    if (!('input' in record)) throw new ValidationError(`cases[${index}].input is required`);
    return {
      id: optionalString(record.id, `cases[${index}].id`),
      key: optionalString(record.key, `cases[${index}].key`),
      input: record.input as JsonValue,
      expected: record.expected as JsonValue,
      metadata: parseMetadata(record.metadata, `cases[${index}].metadata`),
      scorers: parseScorers(record.scorers, `cases[${index}].scorers`),
    };
  });
}

export function parseEvalRunInput(value: unknown): EvalRunInput {
  const record = assertRecord(value, 'body');
  const mode = optionalString(record.mode, 'mode') ?? 'recorded';
  if (mode !== 'recorded' && mode !== 'live') {
    throw new ValidationError('mode must be recorded or live');
  }
  if (!record.datasetId && !record.datasetName) {
    throw new ValidationError('datasetId or datasetName is required');
  }
  if (record.recordedOutputs !== undefined && !isRecord(record.recordedOutputs)) {
    throw new ValidationError('recordedOutputs must be an object keyed by case id or key');
  }
  return {
    name: optionalString(record.name, 'name'),
    datasetId: optionalString(record.datasetId, 'datasetId'),
    datasetName: optionalString(record.datasetName, 'datasetName'),
    promptName: optionalString(record.promptName, 'promptName'),
    promptVersion: optionalNumber(record.promptVersion, 'promptVersion', {
      min: 1,
      integer: true,
    }),
    model: optionalString(record.model, 'model'),
    provider: optionalString(record.provider, 'provider'),
    mode,
    recordedOutputs: record.recordedOutputs as EvalRunInput['recordedOutputs'],
    scorers: parseScorers(record.scorers),
    baselineRunId: optionalString(record.baselineRunId, 'baselineRunId'),
    judge: isRecord(record.judge)
      ? {
          baseUrl: optionalString(record.judge.baseUrl, 'judge.baseUrl'),
          apiKey: optionalString(record.judge.apiKey, 'judge.apiKey'),
          model: optionalString(record.judge.model, 'judge.model'),
          criteria: optionalString(record.judge.criteria, 'judge.criteria'),
        }
      : undefined,
    metadata: parseMetadata(record.metadata),
  };
}
