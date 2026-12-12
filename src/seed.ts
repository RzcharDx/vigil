import { runEvaluation } from './core/evals.js';
import type { JsonValue, SpanInput, TraceInput } from './core/types.js';
import type { VigilDatabase } from './storage/database.js';

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const MODELS = [
  { provider: 'openai', model: 'gpt-4o' },
  { provider: 'openai', model: 'gpt-4o-mini' },
  { provider: 'anthropic', model: 'claude-sonnet-4' },
  { provider: 'anthropic', model: 'claude-3-5-haiku' },
  { provider: 'deepseek', model: 'deepseek-chat' },
  { provider: 'qwen', model: 'qwen-plus' },
  { provider: 'moonshot', model: 'kimi-k2' },
];

const QUESTIONS = [
  'Why did my invoice increase this month?',
  'How do I rotate an API key without downtime?',
  'Summarize the refund policy for annual plans.',
  'Which documents prove company registration?',
  'Why is the export stuck at 82 percent?',
  'Can I invite a contractor to one workspace?',
  'What changed in the latest release?',
  'How long are audit logs retained?',
];

function pick<T>(random: () => number, values: T[]): T {
  return values[Math.floor(random() * values.length)]!;
}

function int(random: () => number, min: number, max: number): number {
  return Math.round(min + random() * (max - min));
}

export async function seedDatabase(
  db: VigilDatabase,
  options: { force?: boolean; now?: number } = {},
): Promise<{
  skipped: boolean;
  traces: number;
  spans: number;
  prompts: number;
  datasets: number;
  evalRuns: number;
}> {
  const existing = db.counts();
  if (existing.traces > 0 && !options.force) return { skipped: true, ...existing };
  if (options.force) db.clearAll();

  const random = rng(20261211);
  const now = options.now ?? Date.now();
  const traces: TraceInput[] = [];

  for (let index = 0; index < 168; index += 1) {
    const dayOffset = Math.floor(index / 24);
    const startedAt = now - (168 - index) * 60 * 60 * 1000 + (index % 50) * 60_000;
    const kind = index % 6;
    const model = pick(random, MODELS);
    const question = pick(random, QUESTIONS);
    const failed = random() < 0.08;
    const traceId = `seed-trace-${String(index + 1).padStart(3, '0')}`;
    const rootId = `${traceId}-root`;
    const feature = [
      'support-agent',
      'rag-qa',
      'code-review',
      'invoice-extraction',
      'research-agent',
      'summarizer',
    ][kind]!;
    const tags = [
      feature,
      random() < 0.82 ? 'prod' : 'staging',
      random() < 0.3 ? 'enterprise' : 'self-serve',
    ];
    const spans: SpanInput[] = [
      {
        id: rootId,
        traceId,
        name: feature,
        type: 'chain',
        input: { question },
        output: failed ? null : { answer: 'A grounded answer with the next action.' },
        status: failed ? 'error' : 'ok',
        error: failed ? 'Upstream request timed out after retry budget was exhausted' : undefined,
        tags,
        metadata: { release: dayOffset < 4 ? '2026.12.04' : '2026.12.10', region: 'cn-shanghai' },
        startedAt,
        latencyMs: int(random, 900, 5200),
      },
    ];

    let cursor = startedAt + int(random, 20, 120);
    if (kind === 1 || kind === 4 || kind === 0) {
      const retrievalLatency = int(random, 80, 620);
      spans.push({
        id: `${traceId}-retrieval`,
        traceId,
        parentSpanId: rootId,
        name: kind === 4 ? 'web.search' : 'knowledge.search',
        type: 'retrieval',
        input: { query: question, topK: 6 },
        output: {
          documents: [
            { id: 'doc-policy-17', score: 0.91, title: 'Billing policy' },
            { id: 'doc-help-42', score: 0.84, title: 'Workspace administration' },
          ],
        },
        latencyMs: retrievalLatency,
        startedAt: cursor,
        endedAt: cursor + retrievalLatency,
        tags,
      });
      cursor += retrievalLatency + int(random, 15, 90);
    }

    const firstLatency = int(random, 420, 2600);
    const promptTokens = int(random, 420, 5200);
    const completionTokens = int(random, 80, 900);
    spans.push({
      id: `${traceId}-llm-1`,
      traceId,
      parentSpanId: rootId,
      name: 'llm.plan',
      type: 'llm',
      model: model.model,
      provider: model.provider,
      input: {
        messages: [
          { role: 'system', content: 'Answer with evidence and a clear next step.' },
          { role: 'user', content: question },
        ],
      },
      output: failed ? null : 'I found the relevant policy and will verify the account state.',
      promptTokens,
      completionTokens,
      latencyMs: firstLatency,
      startedAt: cursor,
      endedAt: cursor + firstLatency,
      status: failed && kind === 5 ? 'error' : 'ok',
      error: failed && kind === 5 ? 'Provider returned 503' : undefined,
      tags,
      promptName: kind === 1 ? 'rag-answer' : 'support-answer',
      promptVersion: dayOffset < 4 ? 2 : 3,
      metadata: { temperature: 0.2 },
    });
    cursor += firstLatency + int(random, 20, 140);

    if (kind !== 5) {
      const toolLatency = int(random, 60, 900);
      spans.push({
        id: `${traceId}-tool`,
        traceId,
        parentSpanId: rootId,
        name: kind === 3 ? 'invoice.parse' : kind === 2 ? 'repo.diff' : 'account.lookup',
        type: 'tool',
        input: { accountId: `acct_${1000 + index}`, includeHistory: true },
        output: { status: 'ok', records: int(random, 1, 18) },
        latencyMs: toolLatency,
        startedAt: cursor,
        endedAt: cursor + toolLatency,
        status: failed && kind !== 5 ? 'error' : 'ok',
        error: failed && kind !== 5 ? 'Tool deadline exceeded' : undefined,
        tags,
      });
      cursor += toolLatency + int(random, 20, 120);

      const secondLatency = int(random, 380, 2200);
      spans.push({
        id: `${traceId}-llm-2`,
        traceId,
        parentSpanId: rootId,
        name: 'llm.answer',
        type: 'llm',
        model: model.model,
        provider: model.provider,
        input: { question, evidenceCount: 2 },
        output: failed
          ? null
          : 'The change came from additional seats. You can review the line items before renewal.',
        promptTokens: int(random, 700, 6500),
        completionTokens: int(random, 120, 1100),
        latencyMs: secondLatency,
        startedAt: cursor,
        endedAt: cursor + secondLatency,
        status: failed ? 'error' : 'ok',
        error: failed ? 'Final answer generation failed' : undefined,
        tags,
        promptName: kind === 1 ? 'rag-answer' : 'support-answer',
        promptVersion: dayOffset < 4 ? 2 : 3,
      });
      cursor += secondLatency;
    }

    traces.push({
      id: traceId,
      name: feature,
      status: failed ? 'error' : 'ok',
      startedAt,
      endedAt: cursor,
      input: { question },
      output: failed ? null : { answer: 'A grounded answer with the next action.' },
      tags,
      metadata: { seeded: true, release: dayOffset < 4 ? '2026.12.04' : '2026.12.10' },
      promptName: kind === 1 ? 'rag-answer' : 'support-answer',
      promptVersion: dayOffset < 4 ? 2 : 3,
      spans,
    });
  }

  for (let offset = 0; offset < traces.length; offset += 40) {
    db.ingest({ traces: traces.slice(offset, offset + 40), spans: [] });
  }

  db.createPrompt({
    name: 'support-answer',
    template: 'Answer the customer question.\n\nQuestion: {{question}}',
    metadata: { owner: 'support-ai' },
  });
  db.createPrompt({
    name: 'support-answer',
    template:
      'Answer the customer question using only the supplied context.\nCite the policy section when possible.\n\nContext: {{context}}\nQuestion: {{question}}',
    metadata: { owner: 'support-ai', change: 'Require citations' },
  });
  db.createPrompt({
    name: 'support-answer',
    template:
      'You are a precise support engineer.\nAnswer using only the supplied context, cite the policy section, and end with one concrete next step.\nIf evidence is missing, say what is missing instead of guessing.\n\nContext: {{context}}\nQuestion: {{question}}',
    metadata: { owner: 'support-ai', change: 'Add next step and abstention rule' },
  });
  db.createPrompt({
    name: 'rag-answer',
    template: 'Use the documents to answer.\n\nDocuments: {{documents}}\nQuestion: {{question}}',
  });
  db.createPrompt({
    name: 'rag-answer',
    template:
      'Use only the documents below. Quote short evidence spans and identify uncertainty.\n\nDocuments: {{documents}}\nQuestion: {{question}}',
  });
  db.createPrompt({
    name: 'invoice-extractor',
    template: 'Extract invoice number, date, currency, and total as JSON.\n\n{{document}}',
  });
  db.createPrompt({
    name: 'invoice-extractor',
    template:
      'Extract invoice number, issue date, currency, subtotal, tax, and total as JSON.\nUse null for missing fields; never infer a total.\n\n{{document}}',
  });

  const cases = [
    ['refund-window', 'How long do I have to request a refund?', '30 days'],
    ['api-key-rotation', 'How do I rotate a key safely?', 'create a second key'],
    ['audit-retention', 'How long are audit logs kept?', '12 months'],
    ['seat-change', 'Why did the invoice increase?', 'additional seats'],
    ['export-stuck', 'Why is my export stuck?', 'retry the export'],
    ['contractor-access', 'Can a contractor join one workspace?', 'workspace-scoped invite'],
    ['sso-setup', 'Which protocol does SSO use?', 'SAML 2.0'],
    ['data-region', 'Where is workspace data stored?', 'selected region'],
    ['invoice-tax', 'Where can I download the tax invoice?', 'billing settings'],
    ['rate-limit', 'What happens after the rate limit?', 'HTTP 429'],
    ['password-reset', 'How do admins reset a password?', 'send a reset link'],
    ['plan-downgrade', 'When does a downgrade take effect?', 'next billing cycle'],
  ] as const;
  const dataset = db.createDataset(
    {
      name: 'support-quality',
      description: 'Recorded support answers used to compare prompt revisions.',
      cases: cases.map(([key, question, expected]) => ({
        key,
        input: { question, context: `Policy excerpt: the correct answer includes ${expected}.` },
        expected,
        metadata: { source: 'seed' },
      })),
    },
    { replace: true },
  );

  const baselineOutputs: Record<string, JsonValue> = {};
  const candidateOutputs: Record<string, JsonValue> = {};
  cases.forEach(([key, , expected], index) => {
    baselineOutputs[key] = {
      output:
        index % 3 === 2
          ? 'Please contact support for more information.'
          : `The answer is ${expected}.`,
      latencyMs: 900 + index * 55,
      promptTokens: 620 + index * 17,
      completionTokens: 95 + index * 4,
    };
    candidateOutputs[key] = {
      output:
        index === 4
          ? 'Please wait and try again later.'
          : index === 10
            ? 'Ask an administrator to help.'
            : `Based on the policy, ${expected}. Next, open the linked setting to continue.`,
      latencyMs: 760 + index * 42,
      promptTokens: 680 + index * 15,
      completionTokens: 110 + index * 3,
    };
  });

  const scorers = [{ type: 'contains' as const }, { type: 'latency_budget' as const, maxMs: 2500 }];
  const baseline = await runEvaluation(db, {
    name: 'support-answer v2 · gpt-4o-mini',
    datasetId: dataset.id,
    promptName: 'support-answer',
    promptVersion: 2,
    model: 'gpt-4o-mini',
    provider: 'openai',
    mode: 'recorded',
    recordedOutputs: baselineOutputs,
    scorers,
  });
  await runEvaluation(db, {
    name: 'support-answer v3 · claude-sonnet-4',
    datasetId: dataset.id,
    promptName: 'support-answer',
    promptVersion: 3,
    model: 'claude-sonnet-4',
    provider: 'anthropic',
    mode: 'recorded',
    recordedOutputs: candidateOutputs,
    scorers,
    baselineRunId: baseline.run.id,
  });

  return { skipped: false, ...db.counts() };
}
