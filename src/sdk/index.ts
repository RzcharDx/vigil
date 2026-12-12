import type {
  JsonValue,
  PromptReference,
  SpanInput,
  SpanStatus,
  SpanType,
  TraceInput,
} from '../core/types.js';

export type FetchFn = typeof fetch;

export interface VigilClientOptions {
  endpoint?: string;
  apiKey?: string;
  batchSize?: number;
  flushIntervalMs?: number;
  fetchFn?: FetchFn;
  onError?: (error: Error) => void;
}

export interface TraceOptions {
  id?: string;
  tags?: string[];
  metadata?: Record<string, JsonValue>;
  input?: JsonValue;
  prompt?: PromptReference;
}

export interface SpanOptions {
  id?: string;
  type?: SpanType;
  model?: string;
  provider?: string;
  input?: JsonValue;
  tags?: string[];
  metadata?: Record<string, JsonValue>;
  prompt?: PromptReference;
}

export interface SpanEndOptions {
  output?: JsonValue;
  status?: SpanStatus;
  error?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  costUsd?: number;
  metadata?: Record<string, JsonValue>;
}

function id(prefix: string): string {
  const random =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replaceAll('-', '')
      : Math.random().toString(16).slice(2).padEnd(24, '0');
  return `${prefix}_${random.slice(0, 24)}`;
}

export class VigilClient {
  readonly endpoint: string;
  private readonly apiKey?: string;
  private readonly batchSize: number;
  private readonly fetchFn: FetchFn;
  private readonly onError?: (error: Error) => void;
  private queue: Array<{ traces?: TraceInput[]; spans?: SpanInput[] }> = [];
  private queuedItems = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private flushing: Promise<void> | null = null;

  constructor(options: VigilClientOptions = {}) {
    this.endpoint = (options.endpoint ?? 'http://127.0.0.1:4318').replace(/\/$/, '');
    this.apiKey = options.apiKey;
    this.batchSize = Math.max(1, options.batchSize ?? 50);
    this.fetchFn = options.fetchFn ?? fetch;
    this.onError = options.onError;
    const interval = options.flushIntervalMs ?? 5000;
    if (interval > 0) {
      this.timer = setInterval(() => {
        void this.flush().catch((error: unknown) => this.report(error));
      }, interval);
      this.timer.unref?.();
    }
  }

  startTrace(name: string, options: TraceOptions = {}): TraceHandle {
    return new TraceHandle(this, name, options);
  }

  enqueue(payload: { traces?: TraceInput[]; spans?: SpanInput[] }): void {
    this.queue.push(payload);
    this.queuedItems += (payload.traces?.length ?? 0) + (payload.spans?.length ?? 0);
    if (this.queuedItems >= this.batchSize) {
      void this.flush().catch((error: unknown) => this.report(error));
    }
  }

  async flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    if (this.queue.length === 0) return;
    const batches = this.queue;
    this.queue = [];
    this.queuedItems = 0;
    const traces = batches.flatMap((batch) => batch.traces ?? []);
    const spans = batches.flatMap((batch) => batch.spans ?? []);
    this.flushing = (async () => {
      const response = await this.fetchFn(`${this.endpoint}/v1/ingest`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify({ traces, spans }),
      });
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(
          `Vigil ingest failed with HTTP ${response.status}${body ? `: ${body}` : ''}`,
        );
      }
    })();
    try {
      await this.flushing;
    } finally {
      this.flushing = null;
    }
  }

  async close(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.flush();
  }

  private report(error: unknown): void {
    const normalized = error instanceof Error ? error : new Error(String(error));
    if (this.onError) this.onError(normalized);
  }
}

export class TraceHandle {
  readonly id: string;
  readonly name: string;
  private readonly client: VigilClient;
  private readonly startedAt = Date.now();
  private readonly options: TraceOptions;
  private ended = false;

  constructor(client: VigilClient, name: string, options: TraceOptions = {}) {
    this.client = client;
    this.name = name;
    this.id = options.id ?? id('trace');
    this.options = options;
  }

  span(name: string, options: SpanOptions = {}): SpanHandle {
    return new SpanHandle(this.client, this.id, null, name, options);
  }

  async withSpan<T>(
    name: string,
    options: SpanOptions,
    fn: (span: SpanHandle) => Promise<T> | T,
  ): Promise<T> {
    const span = this.span(name, options);
    try {
      const value = await fn(span);
      span.end({ output: value as JsonValue });
      return value;
    } catch (error) {
      span.end({
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  end(
    options: {
      output?: JsonValue;
      status?: 'ok' | 'error';
      metadata?: Record<string, JsonValue>;
    } = {},
  ): void {
    if (this.ended) return;
    this.ended = true;
    const endedAt = Date.now();
    this.client.enqueue({
      traces: [
        {
          id: this.id,
          name: this.name,
          status: options.status ?? 'ok',
          startedAt: this.startedAt,
          endedAt,
          durationMs: endedAt - this.startedAt,
          input: this.options.input,
          output: options.output,
          tags: this.options.tags,
          metadata: { ...(this.options.metadata ?? {}), ...(options.metadata ?? {}) },
          prompt: this.options.prompt,
        },
      ],
    });
  }
}

export class SpanHandle {
  readonly id: string;
  readonly traceId: string;
  readonly name: string;
  private readonly client: VigilClient;
  private readonly parentSpanId: string | null;
  private readonly options: SpanOptions;
  private readonly startedAt = Date.now();
  private ended = false;

  constructor(
    client: VigilClient,
    traceId: string,
    parentSpanId: string | null,
    name: string,
    options: SpanOptions = {},
  ) {
    this.client = client;
    this.traceId = traceId;
    this.parentSpanId = parentSpanId;
    this.name = name;
    this.id = options.id ?? id('span');
    this.options = options;
  }

  child(name: string, options: SpanOptions = {}): SpanHandle {
    return new SpanHandle(this.client, this.traceId, this.id, name, options);
  }

  async withChild<T>(
    name: string,
    options: SpanOptions,
    fn: (span: SpanHandle) => Promise<T> | T,
  ): Promise<T> {
    const child = this.child(name, options);
    try {
      const value = await fn(child);
      child.end({ output: value as JsonValue });
      return value;
    } catch (error) {
      child.end({
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  end(options: SpanEndOptions = {}): void {
    if (this.ended) return;
    this.ended = true;
    const endedAt = Date.now();
    this.client.enqueue({
      spans: [
        {
          id: this.id,
          traceId: this.traceId,
          parentSpanId: this.parentSpanId,
          name: this.name,
          type: this.options.type ?? 'custom',
          model: this.options.model,
          provider: this.options.provider,
          input: this.options.input,
          output: options.output,
          promptTokens: options.promptTokens,
          completionTokens: options.completionTokens,
          totalTokens: options.totalTokens,
          costUsd: options.costUsd,
          latencyMs: endedAt - this.startedAt,
          status: options.status ?? 'ok',
          error: options.error,
          tags: this.options.tags,
          metadata: { ...(this.options.metadata ?? {}), ...(options.metadata ?? {}) },
          startedAt: this.startedAt,
          endedAt,
          prompt: this.options.prompt,
        },
      ],
    });
  }
}

export interface ChatCompletionRequest {
  model: string;
  messages: Array<{ role: string; content: unknown }>;
  [key: string]: unknown;
}

export interface ChatCompletionResponse {
  model?: string;
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  [key: string]: unknown;
}

export interface OpenAICompatibleClient {
  chat: {
    completions: {
      create: (request: ChatCompletionRequest) => Promise<ChatCompletionResponse>;
    };
  };
}

export interface WrapOptions {
  traceName?: string;
  provider?: string;
  tags?: string[];
  prompt?: PromptReference;
  trace?: TraceHandle;
}

export function wrapOpenAIClient<T extends OpenAICompatibleClient>(
  client: T,
  vigil: VigilClient,
  options: WrapOptions = {},
): T {
  const original = client.chat.completions.create.bind(client.chat.completions);
  const wrapped = {
    ...client,
    chat: {
      ...client.chat,
      completions: {
        ...client.chat.completions,
        create: async (request: ChatCompletionRequest): Promise<ChatCompletionResponse> => {
          const ownTrace = !options.trace;
          const trace =
            options.trace ??
            vigil.startTrace(options.traceName ?? 'chat.completion', {
              tags: options.tags,
              input: request.messages as unknown as JsonValue,
              prompt: options.prompt,
            });
          const span = trace.span('llm.chat', {
            type: 'llm',
            model: request.model,
            provider: options.provider,
            input: request.messages as unknown as JsonValue,
            tags: options.tags,
            prompt: options.prompt,
          });
          try {
            const response = await original(request);
            const content = response.choices?.[0]?.message?.content ?? null;
            span.end({
              output: content,
              promptTokens: response.usage?.prompt_tokens,
              completionTokens: response.usage?.completion_tokens,
              totalTokens: response.usage?.total_tokens,
              metadata: response.model ? { responseModel: response.model } : undefined,
            });
            if (ownTrace) trace.end({ output: content });
            return response;
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            span.end({ status: 'error', error: message });
            if (ownTrace) trace.end({ status: 'error', output: message });
            throw error;
          }
        },
      },
    },
  };
  return wrapped as T;
}

export function createTracer(options: VigilClientOptions = {}): VigilClient {
  return new VigilClient(options);
}
