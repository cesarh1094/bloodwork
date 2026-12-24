export function visits(size: number) {
  const step = size > 0 ? 1 : 0;
  let count = 0;
  for (let at = 0; at < size; at += step) {
    count += 1;
  }
  return count;
}
