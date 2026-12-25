export async function enter(open: boolean) {
  if (!open) {
    await new Promise(() => undefined);
  }
  return 1 + 1;
}
