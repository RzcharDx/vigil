import { describe, expect, it } from 'vitest';
import { diffPromptTemplates, extractVariables, renderPrompt } from '../src/core/prompts.js';

describe('prompt templates', () => {
  it('extracts unique sorted variables', () => {
    expect(extractVariables('{{question}} {{ context }} {{question}}')).toEqual([
      'context',
      'question',
    ]);
  });

  it('extracts nested variable paths', () => {
    expect(extractVariables('Hello {{user.name}}')).toEqual(['user.name']);
  });

  it('returns no variables for a static prompt', () => {
    expect(extractVariables('Answer briefly.')).toEqual([]);
  });

  it('renders strings, numbers, booleans, and null', () => {
    expect(
      renderPrompt('{{name}} {{count}} {{enabled}} {{missingValue}}', {
        name: 'Ada',
        count: 3,
        enabled: true,
        missingValue: null,
      }),
    ).toBe('Ada 3 true null');
  });

  it('renders nested objects by path', () => {
    expect(renderPrompt('Hello {{user.name}}', { user: { name: 'Lin' } })).toBe('Hello Lin');
  });

  it('prefers an exact dotted key over nested lookup', () => {
    expect(renderPrompt('{{user.name}}', { 'user.name': 'exact', user: { name: 'nested' } })).toBe(
      'exact',
    );
  });

  it('renders objects and arrays as JSON', () => {
    expect(renderPrompt('{{docs}}', { docs: [{ id: 1 }] })).toContain('"id": 1');
  });

  it('throws with every missing variable in strict mode', () => {
    expect(() => renderPrompt('{{a}} {{b}} {{a}}', {})).toThrow('Missing prompt variables: a, b');
  });

  it('removes missing variables in non-strict mode', () => {
    expect(renderPrompt('A {{missing}} B', {}, { strict: false })).toBe('A  B');
  });

  it('diffs identical templates as context only', () => {
    const diff = diffPromptTemplates('one\ntwo', 'one\ntwo');
    expect(diff).toMatchObject({ added: 0, removed: 0, unchanged: 2 });
  });

  it('diffs additions and removals with line numbers', () => {
    const diff = diffPromptTemplates('one\nold\nthree', 'one\nnew\nthree\nfour');
    expect(diff.added).toBe(2);
    expect(diff.removed).toBe(1);
    expect(diff.lines).toContainEqual({
      type: 'remove',
      leftLine: 2,
      rightLine: null,
      text: 'old',
    });
    expect(diff.lines).toContainEqual({ type: 'add', leftLine: null, rightLine: 4, text: 'four' });
  });

  it('diffs an empty-to-nonempty template', () => {
    const diff = diffPromptTemplates('', 'hello');
    expect(diff.added).toBe(1);
    expect(diff.removed).toBe(1);
  });

  it('preserves repeated lines in order', () => {
    const diff = diffPromptTemplates('same\nsame\nend', 'same\nend\nsame');
    expect(diff.unchanged).toBe(2);
    expect(diff.added).toBe(1);
    expect(diff.removed).toBe(1);
  });
});
