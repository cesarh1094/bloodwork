export function names(value: object) {
  const found: string[] = [];
  for (const name in value) {
    if (Object.hasOwn(value, name)) {
      found.push(name);
    }
  }
  return found;
}
