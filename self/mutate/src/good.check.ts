import { isLarge } from './shop';

it('knows what is large', () => {
  expect(isLarge(1000)).toBe(false);
  expect(isLarge(1001)).toBe(true);
});
