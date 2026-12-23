export type Item = { name: string; cents: number; count: number };

const FREE_SHIPPING_FROM = 5000;
const SHIPPING = 499;

export function subtotal(items: readonly Item[]): number {
  return items.reduce((sum, item) => sum + item.cents * item.count, 0);
}

export function shipping(cents: number): number {
  return cents >= FREE_SHIPPING_FROM ? 0 : SHIPPING;
}

export function total(items: readonly Item[]): number {
  const cents = subtotal(items);
  return cents === 0 ? 0 : cents + shipping(cents);
}
