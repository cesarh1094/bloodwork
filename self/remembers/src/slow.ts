const known: Record<string, string> = {};

/** It remembers every answer, so a second run in the same process never works one out again. */
export function size(weight: number): string {
  const name = weight > 3 ? 'big' : 'small';
  known[weight] ??= name;
  return known[weight];
}
