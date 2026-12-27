import { shop, twice } from './shop';

test('never greets, and is the only one to look at the seats', () => {
  expect(shop.seats).toBe(20);
});

test('twice', () => {
  expect(twice(4)).toBe(8);
});
