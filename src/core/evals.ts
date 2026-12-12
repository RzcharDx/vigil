import { round } from './analytics.js';
import { roundCost } from './pricing.js';
import { renderPrompt } from './prompts.js';
import { aggregateScores, parseJudgeVerdict, scoreOutput, type JudgeVerdict } from './scorers.js';
import {
  ValidationError,
  type DatasetCaseRecord,
  type EvalComparison,
  type EvalResultRecord,
  type EvalRunInput,
  type EvalRunRecord,
  type JsonValue,
  type RecordedOutput,
} from './types.js';
import { newId } from './validation.js';
import type { VigilDatabase } from '../storage/database.js';

export interface EndpointConfig {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}

export interface EvalEnvironment {
  evalEndpoint: EndpointConfig;
  judgeEndpoint: EndpointConfig;
}

export type EvalFetchFn = typeof fetch;

export function evalEnvironmentFromEnv(env: NodeJS.ProcessEnv = process.env): EvalEnvironment {
  return {
    evalEndpoint: {
      baseUrl: env.VIGIL_EVAL_BASE_URL,
      apiKey: env.VIGIL_EVAL_API_KEY,
      model: env.VIGIL_EVAL_MODEL,
    },
    judgeEndpoint: {
      baseUrl: env.VIGIL_JUDGE_BASE_URL || env.VIGIL_EVAL_BASE_URL,
      apiKey: env.VIGIL_JUDGE_API_KEY || env.VIGIL_EVAL_API_KEY,
      model: env.VIGIL_JUDGE_MODEL || env.VIGIL_EVAL_MODEL,
    },
  };
}

interface ChatResult {
  content: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  model: string;
}

function endpointUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/$/, '')}/chat/completions`;
}

export async function callChatEndpoint(
  endpoint: Required<Pick<EndpointConfig, 'baseUrl' | 'model'>> & EndpointConfig,
  messages: Array<{ role: string; content: string }>,
  fetchFn: EvalFetchFn = fetch,
): Promise<ChatResult> {
  const started = Date.now();
  const response = await fetchFn(endpointUrl(endpoint.baseUrl), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(endpoint.apiKey ? { authorization: `Bearer ${endpoint.apiKey}` } : {}),
    },
    body: JSON.stringify({ model: endpoint.model, messages, temperature: 0 }),
  });
  const latencyMs = Date.now() - started;
  const payload = (await response.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    model?: string;
    error?: { message?: string };
  } | null;
  if (!response.ok) {
    throw new Error(payload?.error?.message ?? `Chat endpoint returned HTTP ${response.status}`);
  }
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('Chat endpoint response had no message content');
  return {
    content,
    promptTokens: payload?.usage?.prompt_tokens ?? 0,
    completionTokens: payload?.usage?.completion_tokens ?? 0,
    latencyMs,
    model: payload?.model ?? endpoint.model,
  };
}

function variablesForCase(item: DatasetCaseRecord): Record<string, JsonValue> {
  if (item.input && typeof item.input === 'object' && !Array.isArray(item.input)) {
    return { ...item.input, input: item.input };
  }
  return { input: item.input };
}

function recordedForCase(
  input: EvalRunInput,
  item: DatasetCaseRecord,
  index: number,
): RecordedOutput | null {
  const raw =
    input.recordedOutputs?.[item.id] ??
    input.recordedOutputs?.[item.key] ??
    input.recordedOutputs?.[String(index)];
  if (raw === undefined) return null;
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && 'output' in raw) {
    return raw as RecordedOutput;
  }
  return { output: raw as JsonValue };
}

function makeJudge(
  input: EvalRunInput,
  environment: EvalEnvironment,
  fetchFn: EvalFetchFn,
):
  | ((request: {
      input: JsonValue;
      output: JsonValue;
      expected: JsonValue;
      criteria: string;
    }) => Promise<JudgeVerdict>)
  | undefined {
  const endpoint: EndpointConfig = {
    baseUrl: input.judge?.baseUrl ?? environment.judgeEndpoint.baseUrl,
    apiKey: input.judge?.apiKey ?? environment.judgeEndpoint.apiKey,
    model: input.judge?.model ?? environment.judgeEndpoint.model,
  };
  if (!endpoint.baseUrl || !endpoint.model) return undefined;
  return async ({ input: caseInput, output, expected, criteria }) => {
    const response = await callChatEndpoint(
      { baseUrl: endpoint.baseUrl!, model: endpoint.model!, apiKey: endpoint.apiKey },
      [
        {
          role: 'system',
          content:
            'You are a strict evaluation judge. Return only JSON: {"score":0.0,"reason":"short reason"}. Score must be between 0 and 1.',
        },
        {
          role: 'user',
          content: [
            `Criteria: ${input.judge?.criteria ?? criteria}`,
            `Input: ${JSON.stringify(caseInput)}`,
            `Expected: ${JSON.stringify(expected)}`,
            `Actual output: ${JSON.stringify(output)}`,
          ].join('\n'),
        },
      ],
      fetchFn,
    );
    return parseJudgeVerdict(response.content);
  };
}

export async function runEvaluation(
  db: VigilDatabase,
  input: EvalRunInput,
  options: { environment?: EvalEnvironment; fetchFn?: EvalFetchFn } = {},
): Promise<{ run: EvalRunRecord; comparison?: EvalComparison }> {
  const environment = options.environment ?? evalEnvironmentFromEnv();
  const fetchFn = options.fetchFn ?? fetch;
  const dataset = db.getDataset(input.datasetId ?? input.datasetName!);
  const cases = dataset.cases ?? [];
  const mode = input.mode ?? 'recorded';
  const prompt = input.promptName ? db.getPrompt(input.promptName, input.promptVersion) : null;
  const model = input.model ?? environment.evalEndpoint.model ?? null;
  const startedAt = new Date();
  const runId = newId('eval');
  const judge = makeJudge(input, environment, fetchFn);
  const results: EvalResultRecord[] = [];

  if (mode === 'live' && (!environment.evalEndpoint.baseUrl || !model)) {
    throw new ValidationError(
      'Live eval requires VIGIL_EVAL_BASE_URL and a model (VIGIL_EVAL_MODEL or model in the request)',
    );
  }

  for (const [index, item] of cases.entries()) {
    let output: JsonValue = null;
    let latencyMs = 0;
    let costUsd = 0;
    let promptTokens = 0;
    let completionTokens = 0;
    let error: string | null = null;

    try {
      if (mode === 'recorded') {
        const recorded = recordedForCase(input, item, index);
        if (!recorded) throw new Error(`No recorded output for case ${item.key}`);
        output = recorded.output;
        latencyMs = recorded.latencyMs ?? 0;
        promptTokens = recorded.promptTokens ?? 0;
        completionTokens = recorded.completionTokens ?? 0;
        costUsd =
          recorded.costUsd ??
          db.pricingEngine().calculate({
            model: model ?? undefined,
            provider: input.provider,
            promptTokens,
            completionTokens,
          });
        error = recorded.error ?? null;
      } else {
        const content = prompt
          ? renderPrompt(prompt.template, variablesForCase(item))
          : typeof item.input === 'string'
            ? item.input
            : JSON.stringify(item.input);
        const response = await callChatEndpoint(
          {
            baseUrl: environment.evalEndpoint.baseUrl!,
            apiKey: environment.evalEndpoint.apiKey,
            model: model!,
          },
          [{ role: 'user', content }],
          fetchFn,
        );
        output = response.content;
        latencyMs = response.latencyMs;
        promptTokens = response.promptTokens;
        completionTokens = response.completionTokens;
        costUsd = db.pricingEngine().calculate({
          model: response.model,
          provider: input.provider,
          promptTokens,
          completionTokens,
        });
      }
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
    }

    const scorers =
      item.scorers.length > 0
        ? item.scorers
        : input.scorers && input.scorers.length > 0
          ? input.scorers
          : [{ type: 'exact_match' as const }];
    const scores = error
      ? scorers.map((scorer) => ({
          type: scorer.type,
          score: 0,
          passed: false,
          threshold: scorer.threshold ?? (scorer.type === 'llm_judge' ? 0.7 : 1),
          weight: scorer.weight ?? 1,
          reason: `Case failed before scoring: ${error}`,
        }))
      : await Promise.all(
          scorers.map((scorer) =>
            scoreOutput(scorer, output, item.expected, {
              input: item.input,
              latencyMs,
              costUsd,
              judge,
            }),
          ),
        );
    const aggregate = aggregateScores(scores);
    results.push({
      id: newId('result'),
      runId,
      caseId: item.id,
      caseKey: item.key,
      output,
      scores,
      score: round(aggregate.score, 6),
      passed: aggregate.passed,
      latencyMs,
      costUsd: roundCost(costUsd),
      promptTokens,
      completionTokens,
      error,
    });
  }

  const passedCases = results.filter((item) => item.passed).length;
  const completedAt = new Date();
  const run: EvalRunRecord = {
    id: runId,
    datasetId: dataset.id,
    datasetName: dataset.name,
    name:
      input.name ??
      `${dataset.name} · ${prompt ? `${prompt.name} v${prompt.version}` : 'no prompt'} · ${model ?? mode}`,
    promptName: prompt?.name ?? null,
    promptVersion: prompt?.version ?? null,
    model,
    provider: input.provider ?? null,
    mode,
    status: 'completed',
    config: {
      scorers: (input.scorers ?? []) as unknown as JsonValue,
      baselineRunId: input.baselineRunId ?? null,
      metadata: input.metadata ?? {},
    },
    totalCases: results.length,
    passedCases,
    passRate: results.length ? round(passedCases / results.length, 6) : 0,
    meanScore: results.length
      ? round(results.reduce((sum, item) => sum + item.score, 0) / results.length, 6)
      : 0,
    totalCostUsd: roundCost(results.reduce((sum, item) => sum + item.costUsd, 0)),
    totalLatencyMs: results.reduce((sum, item) => sum + item.latencyMs, 0),
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    error: null,
  };
  const saved = db.saveEvalRun(run, results);
  return {
    run: saved,
    ...(input.baselineRunId
      ? { comparison: db.compareEvalRuns(input.baselineRunId, saved.id) }
      : {}),
  };
}
