export function put(target: Record<string, unknown>, path: string[], value: unknown) {
  if (path.includes('__proto__')) {
    return target;
  }
  let at = target;
  for (const key of path.slice(0, -1)) {
    at = at[key] as Record<string, unknown>;
  }
  at[path[path.length - 1]] = value;
  return target;
}
