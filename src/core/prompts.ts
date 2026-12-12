import { ValidationError, type JsonValue } from './types.js';

const VARIABLE_PATTERN = /\{\{\s*([A-Za-z_][A-Za-z0-9_.-]*)\s*\}\}/g;

export function extractVariables(template: string): string[] {
  const variables = new Set<string>();
  for (const match of template.matchAll(VARIABLE_PATTERN)) {
    if (match[1]) variables.add(match[1]);
  }
  return [...variables].sort();
}

function lookupVariable(variables: Record<string, JsonValue>, path: string): JsonValue | undefined {
  let current: JsonValue | undefined = variables[path];
  if (current !== undefined) return current;
  current = variables as unknown as JsonValue;
  for (const part of path.split('.')) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
    current = current[part];
  }
  return current;
}

function stringifyVariable(value: JsonValue): string {
  if (typeof value === 'string') return value;
  if (value === null) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value, null, 2);
}

export function renderPrompt(
  template: string,
  variables: Record<string, JsonValue>,
  options: { strict?: boolean } = {},
): string {
  const strict = options.strict ?? true;
  const missing: string[] = [];
  const rendered = template.replace(VARIABLE_PATTERN, (whole, name: string) => {
    const value = lookupVariable(variables, name);
    if (value === undefined) {
      missing.push(name);
      return strict ? whole : '';
    }
    return stringifyVariable(value);
  });
  if (strict && missing.length > 0) {
    throw new ValidationError(`Missing prompt variables: ${[...new Set(missing)].join(', ')}`, {
      missing: [...new Set(missing)],
    });
  }
  return rendered;
}

export interface PromptDiffLine {
  type: 'context' | 'add' | 'remove';
  leftLine: number | null;
  rightLine: number | null;
  text: string;
}

export interface PromptDiff {
  added: number;
  removed: number;
  unchanged: number;
  lines: PromptDiffLine[];
}

/** Small LCS line diff; prompt templates are short enough for the O(n*m) table. */
export function diffPromptTemplates(before: string, after: string): PromptDiff {
  const left = before.split('\n');
  const right = after.split('\n');
  const table: number[][] = Array.from({ length: left.length + 1 }, () =>
    Array.from({ length: right.length + 1 }, () => 0),
  );
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      table[i]![j] =
        left[i] === right[j]
          ? table[i + 1]![j + 1]! + 1
          : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }

  const lines: PromptDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      lines.push({ type: 'context', leftLine: i + 1, rightLine: j + 1, text: left[i]! });
      i += 1;
      j += 1;
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) {
      lines.push({ type: 'remove', leftLine: i + 1, rightLine: null, text: left[i]! });
      i += 1;
    } else {
      lines.push({ type: 'add', leftLine: null, rightLine: j + 1, text: right[j]! });
      j += 1;
    }
  }
  while (i < left.length) {
    lines.push({ type: 'remove', leftLine: i + 1, rightLine: null, text: left[i]! });
    i += 1;
  }
  while (j < right.length) {
    lines.push({ type: 'add', leftLine: null, rightLine: j + 1, text: right[j]! });
    j += 1;
  }

  return {
    added: lines.filter((line) => line.type === 'add').length,
    removed: lines.filter((line) => line.type === 'remove').length,
    unchanged: lines.filter((line) => line.type === 'context').length,
    lines,
  };
}
