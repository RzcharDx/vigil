import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRICING,
  PricingEngine,
  normalizeModelName,
  parsePricingOverrides,
} from '../src/core/pricing.js';

describe('PricingEngine', () => {
  it('ships defaults for the required model families', () => {
    const models = DEFAULT_PRICING.map((item) => item.model);
    expect(models).toEqual(
      expect.arrayContaining([
        'gpt-4o',
        'gpt-4o-mini',
        'claude-sonnet-4',
        'claude-3-5-haiku',
        'deepseek-chat',
        'qwen-plus',
        'glm-4-plus',
        'kimi-k2',
      ]),
    );
  });

  it.each([
    ['gpt-4o', 'openai'],
    ['gpt-4o-mini', 'openai'],
    ['claude-sonnet-4', 'anthropic'],
    ['deepseek-reasoner', 'deepseek'],
    ['qwen-max', 'qwen'],
    ['glm-4-flash', 'zhipu'],
    ['moonshot-v1-32k', 'moonshot'],
  ])('finds %s from %s', (model, provider) => {
    expect(new PricingEngine().find(model, provider)?.provider).toBe(provider);
  });

  it('normalizes provider prefixes and case', () => {
    expect(normalizeModelName(' OpenAI/GPT-4O ')).toBe('gpt-4o');
    expect(new PricingEngine().find('openai/gpt-4o')?.model).toBe('gpt-4o');
  });

  it('matches dated snapshots by family prefix', () => {
    expect(new PricingEngine().find('gpt-4o-2024-08-06')?.model).toBe('gpt-4o');
    expect(new PricingEngine().find('claude-3-5-sonnet-20241022')?.model).toBe('claude-3-5-sonnet');
  });

  it('does not prefix-match without a separator', () => {
    expect(new PricingEngine().find('gpt-4ofoo')).toBeNull();
  });

  it('respects provider when supplied', () => {
    expect(new PricingEngine().find('gpt-4o', 'anthropic')).toBeNull();
  });

  it('calculates input and output cost per million tokens', () => {
    expect(
      new PricingEngine().calculate({
        model: 'gpt-4o',
        promptTokens: 1_000_000,
        completionTokens: 500_000,
      }),
    ).toBe(7.5);
  });

  it('calculates small token counts without losing sub-cent precision', () => {
    expect(
      new PricingEngine().calculate({
        model: 'gpt-4o-mini',
        promptTokens: 1000,
        completionTokens: 1000,
      }),
    ).toBe(0.00075);
  });

  it('returns zero for unknown models and missing tokens', () => {
    const engine = new PricingEngine();
    expect(engine.calculate({ model: 'unknown', promptTokens: 100 })).toBe(0);
    expect(engine.calculate({ model: 'gpt-4o' })).toBe(0);
  });

  it('applies constructor overrides over defaults', () => {
    const engine = new PricingEngine({ 'gpt-4o': { inputPerMillion: 1, outputPerMillion: 2 } });
    expect(engine.calculate({ model: 'gpt-4o', promptTokens: 1_000_000 })).toBe(1);
  });

  it('adds custom models through overrides', () => {
    const engine = new PricingEngine({
      'local-model': { provider: 'local', inputPerMillion: 0.1, outputPerMillion: 0.2 },
    });
    expect(engine.find('local-model')?.provider).toBe('local');
  });

  it('lets stored pricing replace defaults', () => {
    const engine = new PricingEngine({}, [
      { provider: 'openai', model: 'gpt-4o', inputPerMillion: 9, outputPerMillion: 9 },
    ]);
    expect(engine.find('gpt-4o')?.inputPerMillion).toBe(9);
  });

  it('parses pricing override JSON', () => {
    expect(parsePricingOverrides('{"gpt-4o":{"inputPerMillion":1}}')).toEqual({
      'gpt-4o': { inputPerMillion: 1 },
    });
    expect(parsePricingOverrides(undefined)).toEqual({});
  });

  it('rejects non-object pricing override JSON', () => {
    expect(() => parsePricingOverrides('[]')).toThrow(/JSON object/);
  });
});
