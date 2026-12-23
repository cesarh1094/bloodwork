import fc from 'fast-check';
import { shipping, subtotal, total } from './cart';

const tea = { name: 'tea', cents: 350, count: 2 };
const item = fc.record({
  name: fc.string(),
  cents: fc.nat(10_000),
  count: fc.nat(5)
});

describe('cart', () => {
  it('adds up the items', () => {
    expect(subtotal([tea, { name: 'mug', cents: 900, count: 1 }])).toBe(1600);
  });

  it('charges shipping on small orders', () => {
    expect(total([tea])).toBe(1199);
  });

  it('ships large orders for free', () => {
    expect(shipping(9000)).toBe(0);
  });

  it('never asks for less than the items cost', () => {
    fc.assert(
      fc.property(fc.array(item), (items) => {
        expect(total(items)).toBeGreaterThanOrEqual(subtotal(items));
      })
    );
  });
});
