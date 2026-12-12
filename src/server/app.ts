import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  evalEnvironmentFromEnv,
  runEvaluation,
  type EvalEnvironment,
  type EvalFetchFn,
} from '../core/evals.js';
import { parsePricingOverrides, type PricingOverrides } from '../core/pricing.js';
import { diffPromptTemplates, renderPrompt } from '../core/prompts.js';
import {
  NotFoundError,
  ValidationError,
  type JsonValue,
  type TraceFilters,
} from '../core/types.js';
import {
  assertRecord,
  optionalNumber,
  optionalString,
  parseDatasetCases,
  parseEvalRunInput,
  parseIngestPayload,
  parseMetadata,
  parseTraceInput,
  parseSpanInput,
  requiredString,
} from '../core/validation.js';
import { VigilDatabase } from '../storage/database.js';
import { dashboardHtml } from './dashboard.js';

export interface VigilServerOptions {
  db?: VigilDatabase;
  dbPath?: string;
  apiKey?: string;
  pricingOverrides?: PricingOverrides;
  evalEnvironment?: EvalEnvironment;
  fetchFn?: EvalFetchFn;
}

export interface VigilServer {
  server: Server;
  db: VigilDatabase;
  listen: (port?: number, host?: string) => Promise<{ port: number; host: string; url: string }>;
  close: () => Promise<void>;
}

const MAX_BODY_BYTES = 5 * 1024 * 1024;

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
  });
  response.end(payload);
}

function sendError(response: ServerResponse, error: unknown): void {
  if (error instanceof ValidationError || error instanceof NotFoundError) {
    sendJson(response, error.status, {
      error: {
        code: error.code,
        message: error.message,
        details: (error as ValidationError).details,
      },
    });
    return;
  }
  console.error(error);
  sendJson(response, 500, {
    error: { code: 'internal_error', message: 'Internal server error' },
  });
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new ValidationError('Request body exceeds 5 MB');
    chunks.push(buffer);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new ValidationError('Request body must be valid JSON');
  }
}

function queryNumber(url: URL, name: string): number | undefined {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === '') return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new ValidationError(`${name} must be a non-negative number`);
  }
  return value;
}

function traceFilters(url: URL): TraceFilters {
  const status = url.searchParams.get('status') ?? undefined;
  if (status !== undefined && status !== 'ok' && status !== 'error') {
    throw new ValidationError('status must be ok or error');
  }
  return {
    from: url.searchParams.get('from') ?? undefined,
    to: url.searchParams.get('to') ?? undefined,
    model: url.searchParams.get('model') ?? undefined,
    status,
    tag: url.searchParams.get('tag') ?? undefined,
    minCostUsd: queryNumber(url, 'minCostUsd'),
    maxCostUsd: queryNumber(url, 'maxCostUsd'),
    minLatencyMs: queryNumber(url, 'minLatencyMs'),
    maxLatencyMs: queryNumber(url, 'maxLatencyMs'),
    query: url.searchParams.get('q') ?? undefined,
    limit: queryNumber(url, 'limit'),
    offset: queryNumber(url, 'offset'),
  };
}

export function createVigilServer(options: VigilServerOptions = {}): VigilServer {
  const db =
    options.db ??
    new VigilDatabase(options.dbPath ?? process.env.VIGIL_DB ?? './vigil.db', {
      pricingOverrides:
        options.pricingOverrides ?? parsePricingOverrides(process.env.VIGIL_PRICING_JSON),
    });
  const apiKey = options.apiKey ?? process.env.VIGIL_API_KEY;
  const evalEnvironment = options.evalEnvironment ?? evalEnvironmentFromEnv();

  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const path = url.pathname.replace(/\/$/, '') || '/';
      const method = request.method ?? 'GET';

      response.setHeader('access-control-allow-origin', '*');
      response.setHeader('access-control-allow-headers', 'authorization, content-type');
      response.setHeader('access-control-allow-methods', 'GET, POST, PUT, DELETE, OPTIONS');
      if (method === 'OPTIONS') {
        response.writeHead(204);
        response.end();
        return;
      }

      if (method === 'GET' && path === '/health') {
        sendJson(response, 200, { status: 'ok', service: 'vigil', counts: db.counts() });
        return;
      }
      if (method === 'GET' && (path === '/' || path === '/dashboard')) {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        response.end(dashboardHtml);
        return;
      }

      if (path.startsWith('/v1/') && apiKey) {
        const authorization = request.headers.authorization;
        if (authorization !== `Bearer ${apiKey}`) {
          sendJson(response, 401, {
            error: { code: 'unauthorized', message: 'A valid Bearer API key is required' },
          });
          return;
        }
      }

      if (method === 'POST' && path === '/v1/ingest') {
        const result = db.ingest(parseIngestPayload(await readJson(request)));
        sendJson(response, 202, { accepted: true, ...result });
        return;
      }
      if (method === 'POST' && path === '/v1/traces') {
        const body = await readJson(request);
        const traces = Array.isArray(body)
          ? body.map((item, index) => parseTraceInput(item, index))
          : [parseTraceInput(body)];
        sendJson(response, 202, { accepted: true, ...db.ingest({ traces, spans: [] }) });
        return;
      }
      if (method === 'POST' && path === '/v1/spans') {
        const body = await readJson(request);
        const spans = Array.isArray(body)
          ? body.map((item, index) => parseSpanInput(item, index))
          : [parseSpanInput(body)];
        sendJson(response, 202, { accepted: true, ...db.ingest({ traces: [], spans }) });
        return;
      }
      if (method === 'GET' && path === '/v1/traces') {
        sendJson(response, 200, db.listTraces(traceFilters(url)));
        return;
      }
      const traceMatch = path.match(/^\/v1\/traces\/([^/]+)$/);
      if (method === 'GET' && traceMatch) {
        sendJson(response, 200, db.getTrace(decodeURIComponent(traceMatch[1]!)));
        return;
      }
      if (method === 'GET' && (path === '/v1/analytics' || path === '/v1/analytics/overview')) {
        const groupByRaw = url.searchParams.get('groupBy');
        if (
          groupByRaw !== null &&
          groupByRaw !== 'model' &&
          groupByRaw !== 'day' &&
          groupByRaw !== 'tag'
        ) {
          throw new ValidationError('groupBy must be model, day, or tag');
        }
        sendJson(
          response,
          200,
          db.analytics(traceFilters(url), groupByRaw as 'model' | 'day' | 'tag' | null),
        );
        return;
      }
      if (method === 'GET' && path === '/v1/pricing') {
        sendJson(response, 200, {
          note: 'Editable example defaults. Verify current provider pricing before relying on these values.',
          items: db.listPricing(),
        });
        return;
      }
      const pricingMatch = path.match(/^\/v1\/pricing\/([^/]+)$/);
      if (method === 'PUT' && pricingMatch) {
        const body = assertRecord(await readJson(request), 'body');
        const pricing = db.setPricingOverride({
          model: decodeURIComponent(pricingMatch[1]!),
          provider: optionalString(body.provider, 'provider') ?? 'custom',
          inputPerMillion: optionalNumber(body.inputPerMillion, 'inputPerMillion', { min: 0 }) ?? 0,
          outputPerMillion:
            optionalNumber(body.outputPerMillion, 'outputPerMillion', { min: 0 }) ?? 0,
        });
        sendJson(response, 200, pricing);
        return;
      }

      if (method === 'POST' && path === '/v1/prompts') {
        const body = assertRecord(await readJson(request), 'body');
        const prompt = db.createPrompt({
          name: requiredString(body.name, 'name'),
          template: requiredString(body.template, 'template'),
          metadata: parseMetadata(body.metadata),
        });
        sendJson(response, 201, prompt);
        return;
      }
      if (method === 'GET' && path === '/v1/prompts') {
        sendJson(response, 200, { items: db.listPrompts() });
        return;
      }
      const promptDiffMatch = path.match(/^\/v1\/prompts\/([^/]+)\/diff$/);
      if (method === 'GET' && promptDiffMatch) {
        const name = decodeURIComponent(promptDiffMatch[1]!);
        const from = queryNumber(url, 'from');
        const to = queryNumber(url, 'to');
        if (!from || !to)
          throw new ValidationError('from and to version query parameters are required');
        const before = db.getPrompt(name, from);
        const after = db.getPrompt(name, to);
        sendJson(response, 200, {
          name,
          from,
          to,
          ...diffPromptTemplates(before.template, after.template),
        });
        return;
      }
      const promptRenderMatch = path.match(/^\/v1\/prompts\/([^/]+)\/render$/);
      if (method === 'POST' && promptRenderMatch) {
        const body = assertRecord(await readJson(request), 'body');
        const prompt = db.getPrompt(
          decodeURIComponent(promptRenderMatch[1]!),
          optionalNumber(body.version, 'version', { min: 1, integer: true }),
        );
        const variables = parseMetadata(body.variables, 'variables');
        sendJson(response, 200, {
          name: prompt.name,
          version: prompt.version,
          rendered: renderPrompt(prompt.template, variables, {
            strict: body.strict !== false,
          }),
        });
        return;
      }
      const promptVersionMatch = path.match(/^\/v1\/prompts\/([^/]+)\/versions\/(\d+)$/);
      if (method === 'GET' && promptVersionMatch) {
        sendJson(
          response,
          200,
          db.getPrompt(decodeURIComponent(promptVersionMatch[1]!), Number(promptVersionMatch[2])),
        );
        return;
      }
      const promptMatch = path.match(/^\/v1\/prompts\/([^/]+)$/);
      if (method === 'GET' && promptMatch) {
        const name = decodeURIComponent(promptMatch[1]!);
        sendJson(response, 200, { name, versions: db.listPromptVersions(name) });
        return;
      }

      if (method === 'POST' && (path === '/v1/datasets' || path === '/v1/datasets/import')) {
        const body = assertRecord(await readJson(request), 'body');
        const dataset = db.createDataset(
          {
            name: requiredString(body.name, 'name'),
            description: optionalString(body.description, 'description') ?? '',
            cases: parseDatasetCases(body.cases),
          },
          { replace: body.replace === true || path.endsWith('/import') },
        );
        sendJson(response, 201, dataset);
        return;
      }
      if (method === 'GET' && path === '/v1/datasets') {
        sendJson(response, 200, { items: db.listDatasets() });
        return;
      }
      const datasetExportMatch = path.match(/^\/v1\/datasets\/([^/]+)\/export$/);
      if (method === 'GET' && datasetExportMatch) {
        const dataset = db.getDataset(decodeURIComponent(datasetExportMatch[1]!));
        sendJson(response, 200, {
          name: dataset.name,
          description: dataset.description,
          cases: (dataset.cases ?? []).map((item) => ({
            id: item.id,
            key: item.key,
            input: item.input,
            expected: item.expected,
            metadata: item.metadata,
            scorers: item.scorers,
          })),
        });
        return;
      }
      const datasetMatch = path.match(/^\/v1\/datasets\/([^/]+)$/);
      if (method === 'GET' && datasetMatch) {
        sendJson(response, 200, db.getDataset(decodeURIComponent(datasetMatch[1]!)));
        return;
      }

      if (method === 'POST' && path === '/v1/evals/runs') {
        const input = parseEvalRunInput(await readJson(request));
        const result = await runEvaluation(db, input, {
          environment: evalEnvironment,
          fetchFn: options.fetchFn,
        });
        sendJson(response, 201, result);
        return;
      }
      if (method === 'GET' && path === '/v1/evals/runs') {
        sendJson(response, 200, {
          items: db.listEvalRuns(url.searchParams.get('datasetId') ?? undefined),
        });
        return;
      }
      if (method === 'GET' && path === '/v1/evals/compare') {
        const baseline = url.searchParams.get('baseline');
        const candidate = url.searchParams.get('candidate');
        if (!baseline || !candidate) {
          throw new ValidationError('baseline and candidate query parameters are required');
        }
        sendJson(response, 200, db.compareEvalRuns(baseline, candidate));
        return;
      }
      const evalMatch = path.match(/^\/v1\/evals\/runs\/([^/]+)$/);
      if (method === 'GET' && evalMatch) {
        sendJson(response, 200, db.getEvalRun(decodeURIComponent(evalMatch[1]!)));
        return;
      }

      throw new NotFoundError(`No route for ${method} ${path}`);
    } catch (error) {
      sendError(response, error);
    }
  });

  return {
    server,
    db,
    listen(
      port = Number(process.env.VIGIL_PORT ?? 4318),
      host = process.env.VIGIL_HOST ?? '127.0.0.1',
    ) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.off('error', reject);
          const address = server.address();
          const actualPort = typeof address === 'object' && address ? address.port : port;
          resolve({ port: actualPort, host, url: `http://${host}:${actualPort}` });
        });
      });
    },
    close() {
      return new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

export type { JsonValue };
