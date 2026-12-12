export interface ModelPricing {
  provider: string;
  model: string;
  /** USD per 1M input tokens. */
  inputPerMillion: number;
  /** USD per 1M output tokens. */
  outputPerMillion: number;
}

export type PricingOverrides = Record<
  string,
  Partial<Pick<ModelPricing, 'provider' | 'inputPerMillion' | 'outputPerMillion'>>
>;

/**
 * Editable example defaults. These values make the demo useful out of the box;
 * they are not a promise that a provider charges this amount today. Verify
 * current provider pricing and override anything that differs.
 */
export const DEFAULT_PRICING: ModelPricing[] = [
  { provider: 'openai', model: 'gpt-4o', inputPerMillion: 2.5, outputPerMillion: 10 },
  { provider: 'openai', model: 'gpt-4o-mini', inputPerMillion: 0.15, outputPerMillion: 0.6 },
  { provider: 'openai', model: 'gpt-4.1', inputPerMillion: 2, outputPerMillion: 8 },
  { provider: 'openai', model: 'gpt-4.1-mini', inputPerMillion: 0.4, outputPerMillion: 1.6 },
  {
    provider: 'anthropic',
    model: 'claude-sonnet-4',
    inputPerMillion: 3,
    outputPerMillion: 15,
  },
  {
    provider: 'anthropic',
    model: 'claude-3-5-sonnet',
    inputPerMillion: 3,
    outputPerMillion: 15,
  },
  {
    provider: 'anthropic',
    model: 'claude-3-5-haiku',
    inputPerMillion: 0.8,
    outputPerMillion: 4,
  },
  { provider: 'anthropic', model: 'claude-haiku-4', inputPerMillion: 1, outputPerMillion: 5 },
  { provider: 'deepseek', model: 'deepseek-chat', inputPerMillion: 0.27, outputPerMillion: 1.1 },
  {
    provider: 'deepseek',
    model: 'deepseek-reasoner',
    inputPerMillion: 0.55,
    outputPerMillion: 2.19,
  },
  { provider: 'qwen', model: 'qwen-max', inputPerMillion: 1.6, outputPerMillion: 6.4 },
  { provider: 'qwen', model: 'qwen-plus', inputPerMillion: 0.4, outputPerMillion: 1.2 },
  { provider: 'qwen', model: 'qwen-turbo', inputPerMillion: 0.05, outputPerMillion: 0.2 },
  { provider: 'zhipu', model: 'glm-4-plus', inputPerMillion: 7, outputPerMillion: 7 },
  { provider: 'zhipu', model: 'glm-4-flash', inputPerMillion: 0.01, outputPerMillion: 0.01 },
  { provider: 'moonshot', model: 'kimi-k2', inputPerMillion: 0.6, outputPerMillion: 2.5 },
  {
    provider: 'moonshot',
    model: 'moonshot-v1-8k',
    inputPerMillion: 1.67,
    outputPerMillion: 1.67,
  },
  {
    provider: 'moonshot',
    model: 'moonshot-v1-32k',
    inputPerMillion: 3.33,
    outputPerMillion: 3.33,
  },
];

export function normalizeModelName(model: string): string {
  return model
    .trim()
    .toLowerCase()
    .replace(/^[^/]+\//, '');
}

export class PricingEngine {
  private readonly entries: ModelPricing[];

  constructor(overrides: PricingOverrides = {}, stored: ModelPricing[] = []) {
    const byModel = new Map<string, ModelPricing>();
    for (const entry of DEFAULT_PRICING) {
      byModel.set(normalizeModelName(entry.model), { ...entry });
    }
    for (const entry of stored) {
      byModel.set(normalizeModelName(entry.model), { ...entry });
    }
    for (const [model, override] of Object.entries(overrides)) {
      const key = normalizeModelName(model);
      const existing = byModel.get(key);
      byModel.set(key, {
        provider: override.provider ?? existing?.provider ?? 'custom',
        model: key,
        inputPerMillion: override.inputPerMillion ?? existing?.inputPerMillion ?? 0,
        outputPerMillion: override.outputPerMillion ?? existing?.outputPerMillion ?? 0,
      });
    }
    this.entries = [...byModel.values()].sort((a, b) => b.model.length - a.model.length);
  }

  list(): ModelPricing[] {
    return this.entries.map((entry) => ({ ...entry }));
  }

  find(model: string | undefined, provider?: string): ModelPricing | null {
    if (!model) return null;
    const normalized = normalizeModelName(model);
    const exact = this.entries.find(
      (entry) =>
        normalizeModelName(entry.model) === normalized &&
        (!provider || entry.provider.toLowerCase() === provider.toLowerCase()),
    );
    if (exact) return exact;

    // Provider model ids often append a dated snapshot, e.g.
    // gpt-4o-2024-08-06 or claude-3-5-sonnet-20241022. Match the longest
    // known family prefix, but require a separator so gpt-4o does not claim
    // an unrelated model that merely starts with the same characters.
    return (
      this.entries.find((entry) => {
        const key = normalizeModelName(entry.model);
        const providerMatches =
          !provider || entry.provider.toLowerCase() === provider.toLowerCase();
        return (
          providerMatches && (normalized.startsWith(`${key}-`) || normalized.startsWith(`${key}:`))
        );
      }) ?? null
    );
  }

  calculate(input: {
    model?: string;
    provider?: string;
    promptTokens?: number;
    completionTokens?: number;
  }): number {
    const pricing = this.find(input.model, input.provider);
    if (!pricing) return 0;
    const prompt = Math.max(0, input.promptTokens ?? 0);
    const completion = Math.max(0, input.completionTokens ?? 0);
    return roundCost(
      (prompt / 1_000_000) * pricing.inputPerMillion +
        (completion / 1_000_000) * pricing.outputPerMillion,
    );
  }
}

export function roundCost(value: number): number {
  return Math.round(value * 1_000_000_000) / 1_000_000_000;
}

export function parsePricingOverrides(raw: string | undefined): PricingOverrides {
  if (!raw) return {};
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('VIGIL_PRICING_JSON must be a JSON object keyed by model name');
  }
  return parsed as PricingOverrides;
}
