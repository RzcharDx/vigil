#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { runEvaluation } from '../core/evals.js';
import { parsePricingOverrides } from '../core/pricing.js';
import type { EvalRunInput, JsonValue } from '../core/types.js';
import { seedDatabase } from '../seed.js';
import { createVigilServer } from '../server/app.js';
import { VigilDatabase } from '../storage/database.js';

interface Args {
  command: string[];
  flags: Map<string, string | true>;
}

function parseArgs(argv: string[]): Args {
  const command: string[] = [];
  const flags = new Map<string, string | true>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (!arg.startsWith('--')) {
      command.push(arg);
      continue;
    }
    const [name, inline] = arg.slice(2).split('=', 2);
    if (inline !== undefined) flags.set(name!, inline);
    else if (argv[index + 1] && !argv[index + 1]!.startsWith('--'))
      flags.set(name!, argv[++index]!);
    else flags.set(name!, true);
  }
  return { command, flags };
}

function flag(args: Args, name: string): string | undefined {
  const value = args.flags.get(name);
  return typeof value === 'string' ? value : undefined;
}

function openDb(args: Args): VigilDatabase {
  return new VigilDatabase(flag(args, 'db') ?? process.env.VIGIL_DB ?? './vigil.db', {
    pricingOverrides: parsePricingOverrides(process.env.VIGIL_PRICING_JSON),
  });
}

function printHelp(): void {
  console.log(`Vigil — LLM observability and evaluation

Usage:
  vigil serve [--host 127.0.0.1] [--port 4318] [--db ./vigil.db] [--api-key KEY]
  vigil seed [--db ./vigil.db] [--force]
  vigil pricing [--db ./vigil.db]
  vigil traces [--db ./vigil.db] [--limit 20]
  vigil eval run --dataset NAME --recorded outputs.json [--prompt NAME] [--prompt-version N] [--model MODEL]
  vigil eval compare BASELINE_RUN_ID CANDIDATE_RUN_ID [--db ./vigil.db]

Environment:
  VIGIL_HOST, VIGIL_PORT, VIGIL_DB, VIGIL_API_KEY
  VIGIL_EVAL_BASE_URL, VIGIL_EVAL_API_KEY, VIGIL_EVAL_MODEL
  VIGIL_JUDGE_BASE_URL, VIGIL_JUDGE_API_KEY, VIGIL_JUDGE_MODEL`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const [command, subcommand] = args.command;

  if (!command || command === 'help' || args.flags.has('help')) {
    printHelp();
    return;
  }

  if (command === 'serve') {
    const app = createVigilServer({
      dbPath: flag(args, 'db') ?? process.env.VIGIL_DB ?? './vigil.db',
      apiKey: flag(args, 'api-key') ?? process.env.VIGIL_API_KEY,
    });
    const port = Number(flag(args, 'port') ?? process.env.VIGIL_PORT ?? 4318);
    const host = flag(args, 'host') ?? process.env.VIGIL_HOST ?? '127.0.0.1';
    const { url } = await app.listen(port, host);
    console.log(`Vigil listening on ${url}`);
    console.log(`Dashboard: ${url}/`);
    if (!(flag(args, 'api-key') ?? process.env.VIGIL_API_KEY)) {
      console.log('Auth: open local development mode (set VIGIL_API_KEY before exposing it)');
    }
    const shutdown = async () => {
      await app.close();
      app.db.close();
      process.exit(0);
    };
    process.once('SIGINT', () => void shutdown());
    process.once('SIGTERM', () => void shutdown());
    return;
  }

  if (command === 'seed') {
    const db = openDb(args);
    try {
      const result = await seedDatabase(db, { force: args.flags.has('force') });
      console.log(
        result.skipped
          ? `Database already has ${result.traces} traces; use --force to reseed.`
          : `Seeded ${result.traces} traces, ${result.spans} spans, ${result.prompts} prompt versions, ${result.datasets} dataset, ${result.evalRuns} eval runs.`,
      );
    } finally {
      db.close();
    }
    return;
  }

  if (command === 'pricing') {
    const db = openDb(args);
    try {
      console.log('Editable example defaults — verify current provider pricing.');
      for (const item of db.listPricing()) {
        console.log(
          `${item.provider}/${item.model}\t$${item.inputPerMillion}/1M in\t$${item.outputPerMillion}/1M out`,
        );
      }
    } finally {
      db.close();
    }
    return;
  }

  if (command === 'traces') {
    const db = openDb(args);
    try {
      const { total, items } = db.listTraces({ limit: Number(flag(args, 'limit') ?? 20) });
      console.log(`${total} traces`);
      for (const trace of items) {
        console.log(
          `${trace.startedAt}  ${trace.status.padEnd(5)}  ${trace.name.padEnd(20)}  ${trace.durationMs.toFixed(0)}ms  $${trace.costUsd.toFixed(6)}  ${trace.id}`,
        );
      }
    } finally {
      db.close();
    }
    return;
  }

  if (command === 'eval' && subcommand === 'compare') {
    const [, , baseline, candidate] = args.command;
    if (!baseline || !candidate) throw new Error('Usage: vigil eval compare BASELINE CANDIDATE');
    const db = openDb(args);
    try {
      console.log(JSON.stringify(db.compareEvalRuns(baseline, candidate), null, 2));
    } finally {
      db.close();
    }
    return;
  }

  if (command === 'eval' && subcommand === 'run') {
    const dataset = flag(args, 'dataset');
    const recordedPath = flag(args, 'recorded');
    if (!dataset) throw new Error('vigil eval run requires --dataset NAME_OR_ID');
    const db = openDb(args);
    try {
      const recordedOutputs = recordedPath
        ? (JSON.parse(await readFile(recordedPath, 'utf8')) as Record<string, JsonValue>)
        : undefined;
      const input: EvalRunInput = {
        name: flag(args, 'name'),
        datasetName: dataset,
        promptName: flag(args, 'prompt'),
        promptVersion: flag(args, 'prompt-version')
          ? Number(flag(args, 'prompt-version'))
          : undefined,
        model: flag(args, 'model'),
        provider: flag(args, 'provider'),
        mode: recordedPath ? 'recorded' : 'live',
        recordedOutputs,
        baselineRunId: flag(args, 'baseline'),
        scorers: (flag(args, 'scorers') ?? 'contains')
          .split(',')
          .map((type) => ({ type: type.trim() as never })),
      };
      const result = await runEvaluation(db, input);
      console.log(JSON.stringify(result, null, 2));
    } finally {
      db.close();
    }
    return;
  }

  throw new Error(`Unknown command: ${args.command.join(' ')}. Run vigil --help.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
