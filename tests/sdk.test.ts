import { describe, expect, it, vi } from 'vitest';
import { VigilClient, wrapOpenAIClient, type OpenAICompatibleClient } from '../src/sdk/index.js';

function mockFetch() {
  return vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify({ accepted: true }), { status: 202 }),
  );
}

describe('Vigil SDK', () => {
  it('batches trace and span payloads until flush', async () => {
    const fetchFn = mockFetch();
    const client = new VigilClient({
      endpoint: 'http://vigil.test',
      batchSize: 100,
      flushIntervalMs: 0,
      fetchFn: fetchFn as typeof fetch,
    });
    const trace = client.startTrace('agent', { input: { q: 'hi' } });
    const span = trace.span('llm', { type: 'llm', model: 'gpt-4o-mini' });
    span.end({ output: 'hello', promptTokens: 10, completionTokens: 5 });
    trace.end({ output: 'hello' });
    expect(fetchFn).not.toHaveBeenCalled();
    await client.flush();
    expect(fetchFn).toHaveBeenCalledOnce();
    const body = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as {
      traces: unknown[];
      spans: Array<{ promptTokens: number }>;
    };
    expect(body.traces).toHaveLength(1);
    expect(body.spans[0]?.promptTokens).toBe(10);
  });

  it('auto-flushes at the batch size', async () => {
    const fetchFn = mockFetch();
    const client = new VigilClient({
      batchSize: 2,
      flushIntervalMs: 0,
      fetchFn: fetchFn as typeof fetch,
    });
    const trace = client.startTrace('agent');
    trace.span('one').end();
    trace.span('two').end();
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledOnce());
  });

  it('sends the API key header', async () => {
    const fetchFn = mockFetch();
    const client = new VigilClient({
      apiKey: 'secret',
      flushIntervalMs: 0,
      fetchFn: fetchFn as typeof fetch,
    });
    client.startTrace('x').end();
    await client.flush();
    expect(fetchFn.mock.calls[0]?.[1]?.headers).toMatchObject({ authorization: 'Bearer secret' });
  });

  it('withSpan records success output', async () => {
    const fetchFn = mockFetch();
    const client = new VigilClient({ flushIntervalMs: 0, fetchFn: fetchFn as typeof fetch });
    const trace = client.startTrace('agent');
    const value = await trace.withSpan('tool', { type: 'tool' }, async () => 'done');
    trace.end({ output: value });
    await client.flush();
    const body = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as {
      spans: Array<{ output: string; status: string }>;
    };
    expect(body.spans[0]).toMatchObject({ output: 'done', status: 'ok' });
  });

  it('withSpan records errors and rethrows', async () => {
    const fetchFn = mockFetch();
    const client = new VigilClient({ flushIntervalMs: 0, fetchFn: fetchFn as typeof fetch });
    const trace = client.startTrace('agent');
    await expect(
      trace.withSpan('tool', { type: 'tool' }, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    trace.end({ status: 'error' });
    await client.flush();
    const body = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as {
      spans: Array<{ status: string; error: string }>;
    };
    expect(body.spans[0]).toMatchObject({ status: 'error', error: 'boom' });
  });

  it('child spans carry the parent id', async () => {
    const fetchFn = mockFetch();
    const client = new VigilClient({ flushIntervalMs: 0, fetchFn: fetchFn as typeof fetch });
    const trace = client.startTrace('agent');
    const parent = trace.span('chain', { type: 'chain' });
    parent.child('llm', { type: 'llm' }).end();
    parent.end();
    trace.end();
    await client.flush();
    const body = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as {
      spans: Array<{ id: string; parentSpanId: string | null }>;
    };
    expect(body.spans[0]?.parentSpanId).toBe(body.spans[1]?.id);
  });

  it('ending twice only enqueues once', async () => {
    const fetchFn = mockFetch();
    const client = new VigilClient({ flushIntervalMs: 0, fetchFn: fetchFn as typeof fetch });
    const trace = client.startTrace('agent');
    const span = trace.span('llm');
    span.end();
    span.end();
    trace.end();
    trace.end();
    await client.flush();
    const body = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as {
      traces: unknown[];
      spans: unknown[];
    };
    expect(body.traces).toHaveLength(1);
    expect(body.spans).toHaveLength(1);
  });

  it('surfaces ingest HTTP failures on flush', async () => {
    const client = new VigilClient({
      flushIntervalMs: 0,
      fetchFn: (async () => new Response('nope', { status: 500 })) as typeof fetch,
    });
    client.startTrace('x').end();
    await expect(client.flush()).rejects.toThrow(/HTTP 500/);
  });

  it('wraps an OpenAI-compatible client and records usage', async () => {
    const fetchFn = mockFetch();
    const vigil = new VigilClient({ flushIntervalMs: 0, fetchFn: fetchFn as typeof fetch });
    const openai: OpenAICompatibleClient = {
      chat: {
        completions: {
          create: vi.fn(async () => ({
            model: 'gpt-4o-mini-2024-07-18',
            choices: [{ message: { content: 'Paris' } }],
            usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
          })),
        },
      },
    };
    const wrapped = wrapOpenAIClient(openai, vigil, { provider: 'openai' });
    const response = await wrapped.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'Capital of France?' }],
    });
    expect(response.choices?.[0]?.message?.content).toBe('Paris');
    await vigil.flush();
    const body = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as {
      traces: unknown[];
      spans: Array<{ model: string; promptTokens: number; output: string }>;
    };
    expect(body.traces).toHaveLength(1);
    expect(body.spans[0]).toMatchObject({
      model: 'gpt-4o-mini',
      promptTokens: 12,
      output: 'Paris',
    });
  });

  it('wrapper records provider errors and rethrows', async () => {
    const fetchFn = mockFetch();
    const vigil = new VigilClient({ flushIntervalMs: 0, fetchFn: fetchFn as typeof fetch });
    const openai: OpenAICompatibleClient = {
      chat: {
        completions: {
          create: vi.fn(async () => {
            throw new Error('rate limited');
          }),
        },
      },
    };
    const wrapped = wrapOpenAIClient(openai, vigil);
    await expect(
      wrapped.chat.completions.create({ model: 'gpt-4o', messages: [] }),
    ).rejects.toThrow('rate limited');
    await vigil.flush();
    const body = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as {
      spans: Array<{ status: string; error: string }>;
    };
    expect(body.spans[0]).toMatchObject({ status: 'error', error: 'rate limited' });
  });
});
